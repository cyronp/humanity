import {
  type AgentCommand,
  HUMANITY_MCP_SERVER,
  parseMcpToolName,
  type ReasoningEffort,
  toolMode,
} from "@humanity/contracts"
import { simulateEdit, simulateWrite } from "@humanity/diff"
import { Context, Effect, Exit, Fiber, Layer, Option, Queue, Ref, Stream } from "effect"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, isAbsolute, join } from "node:path"
import { answerMcp, HumanityMcp } from "../mcp/HumanityMcp.ts"
import {
  type AgentRunOptions,
  AgentRunner,
  type AgentExtensions,
  type AgentUserMessage,
  type PermissionDecision,
  type ToolPermissionRequest,
} from "./AgentRunner.ts"

interface ToolResult {
  readonly content: ReadonlyArray<{ readonly text: string }>
  readonly isError?: boolean
}

export type FakeStep =
  | { readonly text: string }
  | {
      readonly tool: string
      readonly input: Record<string, unknown>
      readonly output?: string
    }
  | { readonly hang: true }
  | { readonly wait: true }
  | { readonly suggestion: string }
  | { readonly commands: ReadonlyArray<AgentCommand> }
  | { readonly raw: Record<string, unknown> }
  | { readonly afterwards: ReadonlyArray<FakeStep> }

export type FakeScript = (prompt: string, turn: number) => ReadonlyArray<FakeStep>

export interface PermissionLogEntry extends ToolPermissionRequest {
  readonly decision: PermissionDecision | "interrupted"
}

export class FakeAgentLog extends Context.Service<
  FakeAgentLog,
  {
    readonly runs: Ref.Ref<ReadonlyArray<AgentRunOptions>>
    readonly prompts: Ref.Ref<ReadonlyArray<string>>
    readonly sent: Ref.Ref<ReadonlyArray<AgentUserMessage>>
    readonly steered: Ref.Ref<ReadonlyArray<AgentUserMessage>>
    readonly permissions: Ref.Ref<ReadonlyArray<PermissionLogEntry>>
    readonly modelChanges: Ref.Ref<ReadonlyArray<string | undefined>>
    readonly effortChanges: Ref.Ref<ReadonlyArray<ReasoningEffort | undefined>>
    readonly extensionChanges: Ref.Ref<ReadonlyArray<AgentExtensions>>
    readonly stoppedTasks: Ref.Ref<ReadonlyArray<string>>
    readonly wakeUps: Queue.Queue<void>
  }
>()("humanity/test/FakeAgentLog") {}

const readOrEmpty = (path: string) => {
  try {
    return readFileSync(path, "utf8")
  } catch {
    return ""
  }
}

const executeTool = (cwd: string, step: Extract<FakeStep, { tool: string }>) => {
  if (step.tool !== "Edit" && step.tool !== "Write") {
    return { content: step.output ?? `${step.tool} ran.`, isError: false }
  }
  const rawPath = String(step.input["file_path"] ?? "")
  const path = isAbsolute(rawPath) ? rawPath : join(cwd, rawPath)
  const simulation =
    step.tool === "Write"
      ? simulateWrite({ content: String(step.input["content"] ?? "") })
      : simulateEdit(readOrEmpty(path), {
          old_string: String(step.input["old_string"] ?? ""),
          new_string: String(step.input["new_string"] ?? ""),
          replace_all: step.input["replace_all"] === true,
        })
  if (!simulation.ok) return { content: simulation.reason, isError: true }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, simulation.content)
  return { content: step.output ?? `The file ${rawPath} has been updated.`, isError: false }
}

export const AgentRunnerFake = (script: FakeScript) =>
  Layer.effect(
    AgentRunner,
    Effect.gen(function* () {
      const log = yield* FakeAgentLog
      const mcp = yield* HumanityMcp
      let runCounter = 0

      const callHumanity = (
        options: AgentRunOptions,
        tool: string,
        input: Record<string, unknown>,
        toolUseId: string,
      ) =>
        Effect.gen(function* () {
          const server = options.extensions.mcpServers[HUMANITY_MCP_SERVER]
          const tools = mcp.toolsFor(server?.type === "http" ? server.headers["Authorization"] : "")
          if (tools === undefined) return { content: "Unauthorized.", isError: true }
          const reply = yield* answerMcp(tools, {
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: {
              name: tool,
              arguments: input,
              _meta: { "claudecode/toolUseId": toolUseId },
            },
          })
          const called = (reply.body as { readonly result?: ToolResult } | undefined)?.result
          return {
            content: called?.content.map((part) => part.text).join("\n") ?? "",
            isError: called?.isError === true,
          }
        })

      const start = (options: AgentRunOptions) =>
        Effect.gen(function* () {
          yield* Ref.update(log.runs, (runs) => [...runs, options])
          const runNumber = ++runCounter
          const sdkSessionId =
            options.forkAt === undefined
              ? (options.resume ?? `fake-sdk-session-${runNumber}`)
              : `fake-fork-${runNumber}`
          let messageCounter = 0
          const outbox = yield* Queue.unbounded<unknown>()
          const prompts = yield* Queue.unbounded<string>()
          const current = yield* Ref.make(Option.none<Fiber.Fiber<void>>())
          let turn = 0
          let pending = 0
          let interruptRequested = false
          let toolCounter = 0
          const emit = (message: unknown) => Queue.offer(outbox, message).pipe(Effect.asVoid)

          const base = { session_id: sdkSessionId, uuid: "00000000-0000-0000-0000-000000000000" }
          const assistant = (content: ReadonlyArray<unknown>) =>
            emit({
              type: "assistant",
              message: { content, model: "fake-model" },
              parent_tool_use_id: null,
              ...base,
              uuid: `fake-uuid-${runNumber}-${++messageCounter}`,
            })

          const decide = (step: Extract<FakeStep, { tool: string }>, toolUseId: string) =>
            Effect.gen(function* () {
              const asks =
                options.asksFirst === undefined
                  ? false
                  : yield* options.asksFirst(step.tool, step.input)
              if (
                toolMode(step.tool) === "auto" &&
                options.allowedTools.includes(step.tool) &&
                !asks
              ) {
                return { behavior: "allow" } satisfies PermissionDecision
              }
              const request = { toolName: step.tool, input: step.input, toolUseId }
              return yield* options.canUseTool(request).pipe(
                Effect.tap((decision) =>
                  Ref.update(log.permissions, (entries) => [...entries, { ...request, decision }]),
                ),
                Effect.onInterrupt(() =>
                  Ref.update(log.permissions, (entries) => [
                    ...entries,
                    { ...request, decision: "interrupted" as const },
                  ]),
                ),
              )
            })

          const emitInterrupted = emit({
            type: "result",
            subtype: "error_during_execution",
            is_error: true,
            duration_ms: 1,
            num_turns: 1,
            total_cost_usd: 0,
            ...base,
          })

          const emitInit = emit({
            type: "system",
            subtype: "init",
            model: "fake-model",
            tools: ["Read", "Glob", "Grep", "Edit", "Write", "Bash", "Skill"],
            skills: [],
            mcp_servers: [],
            ...base,
          })

          const runTurn = (prompt: string): Effect.Effect<void> =>
            Effect.suspend(() => {
              turn++
              const steps = script(prompt, turn)
              return Effect.andThen(turn === 1 ? emitInit : Effect.void, runSteps(steps))
            })

          const runSteps = (steps: ReadonlyArray<FakeStep>): Effect.Effect<void> =>
            Effect.gen(function* () {
              let lastText: string | undefined
              let afterwards: ReadonlyArray<FakeStep> | undefined
              let suggestion: string | undefined
              for (const step of steps) {
                if ("hang" in step) {
                  yield* Effect.never
                  continue
                }
                if ("wait" in step) {
                  yield* Queue.take(log.wakeUps)
                  continue
                }
                if ("suggestion" in step) {
                  suggestion = step.suggestion
                  continue
                }
                if ("commands" in step) {
                  yield* options.onCommands?.(step.commands) ?? Effect.void
                  continue
                }
                if ("raw" in step) {
                  yield* emit({ ...base, ...step.raw })
                  continue
                }
                if ("afterwards" in step) {
                  afterwards = step.afterwards
                  continue
                }
                if ("text" in step) {
                  lastText = step.text
                  yield* emit({
                    type: "stream_event",
                    event: {
                      type: "content_block_delta",
                      index: 0,
                      delta: { type: "text_delta", text: step.text },
                    },
                    parent_tool_use_id: null,
                    ...base,
                  })
                  yield* assistant([{ type: "text", text: step.text }])
                  continue
                }
                const toolUseId = `toolu_fake_${runNumber}_${++toolCounter}`
                yield* assistant([
                  { type: "tool_use", id: toolUseId, name: step.tool, input: step.input },
                ])
                const decision = yield* decide(step, toolUseId)
                const parsed = parseMcpToolName(step.tool)
                const humanityTool =
                  parsed?.server === HUMANITY_MCP_SERVER ? parsed.tool : undefined
                const result =
                  decision.behavior !== "allow"
                    ? { content: decision.message, isError: true }
                    : humanityTool !== undefined
                      ? yield* callHumanity(options, humanityTool, step.input, toolUseId)
                      : executeTool(options.cwd, step)
                yield* emit({
                  type: "user",
                  message: {
                    role: "user",
                    content: [
                      {
                        type: "tool_result",
                        tool_use_id: toolUseId,
                        content: result.content,
                        is_error: result.isError,
                      },
                    ],
                  },
                  parent_tool_use_id: null,
                  ...base,
                })
              }
              yield* emit({
                type: "result",
                subtype: "success",
                is_error: false,
                result: lastText ?? "",
                duration_ms: 1,
                num_turns: 1,
                total_cost_usd: 0,
                usage: { input_tokens: 10, output_tokens: 5 },
                ...base,
              })
              if (suggestion !== undefined && options.suggestsPrompts === true) {
                yield* emit({ type: "prompt_suggestion", suggestion, ...base })
              }
              if (afterwards === undefined) return
              yield* Queue.take(log.wakeUps)
              const [first, ...rest] = afterwards
              if (first !== undefined && "raw" in first) {
                yield* emit({ ...base, ...first.raw })
                yield* emitInit
                return yield* runSteps(rest)
              }
              yield* emitInit
              yield* runSteps(afterwards)
            })

          yield* Effect.gen(function* () {
            while (true) {
              const prompt = yield* Queue.take(prompts)
              if (interruptRequested) {
                interruptRequested = false
                turn++
                yield* emitInterrupted
              } else {
                const fiber = yield* Effect.forkChild(runTurn(prompt))
                yield* Ref.set(current, Option.some(fiber))
                if (interruptRequested) {
                  interruptRequested = false
                  yield* Fiber.interrupt(fiber)
                }
                const exit = yield* Fiber.await(fiber)
                yield* Ref.set(current, Option.none())
                if (Exit.isFailure(exit)) yield* emitInterrupted
              }
              pending--
            }
          }).pipe(Effect.forkScoped)

          return {
            messages: Stream.fromQueue(outbox),
            send: (message: AgentUserMessage) =>
              Effect.sync(() => pending++).pipe(
                Effect.andThen(Ref.update(log.prompts, (all) => [...all, message.text])),
                Effect.andThen(Ref.update(log.sent, (all) => [...all, message])),
                Effect.andThen(Queue.offer(prompts, message.text)),
                Effect.asVoid,
              ),
            steering: "native" as const,
            steer: (message: AgentUserMessage) =>
              Ref.get(current).pipe(
                Effect.flatMap((running) =>
                  Option.isNone(running)
                    ? Effect.succeed("rejected" as const)
                    : Ref.update(log.steered, (all) => [...all, message]).pipe(
                        Effect.as("accepted" as const),
                      ),
                ),
              ),
            interrupt: Ref.get(current).pipe(
              Effect.flatMap(
                Option.match({
                  onNone: () =>
                    Effect.sync(() => {
                      if (pending > 0) interruptRequested = true
                    }),
                  onSome: (fiber) => Fiber.interrupt(fiber),
                }),
              ),
            ),
            setModel: (model: string | undefined) =>
              Ref.update(log.modelChanges, (all) => [...all, model]),
            setEffort: (effort: ReasoningEffort | undefined) =>
              Ref.update(log.effortChanges, (all) => [...all, effort]),
            applyExtensions: (extensions: AgentExtensions) =>
              Ref.update(log.extensionChanges, (all) => [...all, extensions]),
            stopTask: (taskId: string) =>
              Ref.update(log.stoppedTasks, (all) => [...all, taskId]).pipe(
                Effect.andThen(
                  emit({
                    type: "system",
                    subtype: "task_notification",
                    task_id: taskId,
                    status: "stopped",
                    output_file: "",
                    summary: "",
                    ...base,
                  }),
                ),
              ),
            contextUsage: Effect.sync(() => ({ usedTokens: turn * 20_000, maxTokens: 200_000 })),
            planUsage: Effect.succeed({
              fiveHour: { utilization: 62, resetsAt: "2099-01-01T00:00:00.000Z" },
              sevenDay: { utilization: 30, resetsAt: "2099-01-05T00:00:00.000Z" },
              models: [{ name: "Fable", utilization: 80, resetsAt: null }],
            }),
          }
        })

      return AgentRunner.of({ start })
    }),
  ).pipe(
    Layer.provideMerge(
      Layer.effect(
        FakeAgentLog,
        Effect.gen(function* () {
          return FakeAgentLog.of({
            runs: yield* Ref.make<ReadonlyArray<AgentRunOptions>>([]),
            prompts: yield* Ref.make<ReadonlyArray<string>>([]),
            sent: yield* Ref.make<ReadonlyArray<AgentUserMessage>>([]),
            steered: yield* Ref.make<ReadonlyArray<AgentUserMessage>>([]),
            permissions: yield* Ref.make<ReadonlyArray<PermissionLogEntry>>([]),
            modelChanges: yield* Ref.make<ReadonlyArray<string | undefined>>([]),
            effortChanges: yield* Ref.make<ReadonlyArray<ReasoningEffort | undefined>>([]),
            extensionChanges: yield* Ref.make<ReadonlyArray<AgentExtensions>>([]),
            stoppedTasks: yield* Ref.make<ReadonlyArray<string>>([]),
            wakeUps: yield* Queue.unbounded<void>(),
          })
        }),
      ),
    ),
  )
