import { COMPACT } from "./agentCommands.ts"
import {
  AUTO_TOOLS,
  commandIn,
  type ContextUsage,
  HUMANITY_MCP_SERVER,
  OPEN_THREAD_TOOL_NAME,
  parseMcpToolName,
  PATCH_TOOL,
  QUESTION_TOOL,
  type ReasoningEffort,
  SHELL_TOOL,
} from "@humanity/contracts"
import { type Cause, Deferred, Effect, Exit, Option, Queue, Schema, Scope, Stream } from "effect"
import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import {
  type AppServer,
  CodexFailed,
  type ServerMessage,
  type ServerReply,
} from "../codex/AppServer.ts"
import { readCodexPlanUsage } from "../codex/Codex.ts"
import {
  ApprovalRequest,
  ConfigResponse,
  ElicitationRequest,
  ItemNotification,
  PatchUpdated,
  PlanUpdated,
  ThreadResponse,
  type ThreadItem,
  type TokenBreakdown,
  TokenUsageUpdated,
  TurnResponse,
  UserInputRequest,
} from "../codex/protocol.ts"
import { decode, isRecord } from "../unknown.ts"
import {
  type AgentExtensions,
  type AgentRun,
  AgentRunError,
  type AgentRunOptions,
  type AgentUserMessage,
} from "./AgentRunner.ts"
import { answerMcpRequest } from "./mcpRequest.ts"
import { withMentions } from "./mentions.ts"
import {
  CODEX_PLAN_COMPLETED,
  CODEX_PLAN_STARTED,
  CODEX_READY,
  codexEvent,
  type CodexTurnUsage,
  patchInput,
} from "./normalizeCodex.ts"
import { makeLogUnreadable } from "./unreadable.ts"

export type CodexConnect = (options: {
  readonly codexHome?: string | undefined
  readonly environment?: Readonly<Record<string, string>> | undefined
  readonly cwd: string
  readonly onRequest: (request: ServerMessage) => Effect.Effect<ServerReply, CodexFailed>
  readonly onNotification?: ((notification: ServerMessage) => Effect.Effect<void>) | undefined
}) => Effect.Effect<AppServer, CodexFailed, Scope.Scope>

const INSTRUCTIONS = `You are running inside Humanity, an app where a human runs coding agents in threads.
The human chooses how much each thread does on its own. Depending on that, a file change, shell command or MCP tool may wait for them to allow or deny it.
When a command or file change is declined, the message that follows is the human's decision and feedback. Follow it instead of retrying the same call.`

const OPEN_THREAD_INSTRUCTIONS = `
When the human asks you to open or start a new thread, use the ${OPEN_THREAD_TOOL_NAME} tool of the ${HUMANITY_MCP_SERVER} MCP server. Its description says whether you may open one on your own.`

export const codexInstructions = (offersOpenThread: boolean, workspace?: string): string =>
  [
    offersOpenThread ? INSTRUCTIONS + OPEN_THREAD_INSTRUCTIONS : INSTRUCTIONS,
    ...(workspace === undefined ? [] : [workspace]),
  ].join("\n\n")

const APPROVAL_POLICY = "untrusted"
// Codex types into a command it left running without asking anyone. Without a terminal it cannot;
// Humanity's own terminal tools ask.
const NO_TYPING = { unified_exec_tty: false }
const APPROVALS_REVIEWER = "user"

const OPEN_TIMEOUT = "2 minutes"
export const CODEX_STOP_GRACE = "15 seconds"

const decodeThread = decode(ThreadResponse)
const decodeRerouted = Schema.decodeUnknownOption(
  Schema.Struct({
    fromModel: Schema.String,
    toModel: Schema.String,
    reason: Schema.optional(Schema.NullOr(Schema.String)),
  }),
)
const decodeServerStatus = Schema.decodeUnknownOption(
  Schema.Struct({
    name: Schema.String,
    status: Schema.String,
    error: Schema.optional(Schema.NullOr(Schema.String)),
  }),
)
const decodeTurn = decode(TurnResponse)
const decodeConfig = decode(ConfigResponse)
const decodeUsage = decode(TokenUsageUpdated)
const decodeItem = decode(ItemNotification)
const decodePatchUpdated = decode(PatchUpdated)
const decodePlan = decode(PlanUpdated)
const decodeApproval = decode(ApprovalRequest)
const decodeUserInput = decode(UserInputRequest)
const decodeElicitation = decode(ElicitationRequest)

const idIn = (params: unknown, key: "threadId" | "turnId"): string | undefined => {
  const id = isRecord(params) ? params[key] : undefined
  return typeof id === "string" ? id : undefined
}

const threadIdOf = (params: unknown) => idIn(params, "threadId")

const textInput = (text: string) => ({ type: "text", text, text_elements: [] })

export const codexUserInput = (
  message: AgentUserMessage,
  notes: ReadonlyArray<string> = [],
): ReadonlyArray<unknown> => {
  const images: Array<unknown> = []
  let text = message.text
  for (const file of message.attachments) {
    switch (file.kind) {
      case "image":
        images.push({ type: "image", url: `data:${file.mediaType};base64,${file.base64}` })
        break
      case "text":
        text += `\n\n<file name="${file.name}">\n${file.text}\n</file>`
        break
      case "pdf":
        text += `\n\n[The PDF ${file.name} was attached, but Codex cannot read PDF files.]`
        break
    }
  }
  if (notes.length > 0) {
    text = `[About calls that were declined in your last turn]\n${notes.join("\n")}\n\n${text}`
  }
  return [...images, textInput(text)]
}

const humanityAutoTools: Record<string, unknown> = Object.fromEntries(
  AUTO_TOOLS.flatMap((toolName) => {
    const parsed = parseMcpToolName(toolName)
    return parsed?.server === HUMANITY_MCP_SERVER
      ? [[parsed.tool, { approval_mode: "approve" }] as const]
      : []
  }),
)

const promptOnlyTools = (entry: unknown): Record<string, unknown> | undefined => {
  if (!isRecord(entry) || !isRecord(entry["tools"])) return undefined
  const tools = Object.keys(entry["tools"])
  if (tools.length === 0) return undefined
  return Object.fromEntries(tools.map((tool) => [tool, { approval_mode: "prompt" }]))
}

const mcpServerConfig = (
  extensions: AgentExtensions,
  configured: Readonly<Record<string, unknown>>,
): Record<string, unknown> => {
  const servers: Record<string, unknown> = {}
  for (const [name, entry] of Object.entries(configured)) {
    const tools = promptOnlyTools(entry)
    servers[name] = {
      default_tools_approval_mode: "prompt",
      ...(tools === undefined ? {} : { tools }),
    }
  }
  for (const [name, server] of Object.entries(extensions.mcpServers)) {
    if (server.type === "sse") continue
    const existingTools =
      name === HUMANITY_MCP_SERVER ? undefined : promptOnlyTools(configured[name])
    servers[name] = {
      ...(server.type === "stdio"
        ? { command: server.command, args: [...server.args], env: { ...server.env } }
        : {
            url: server.url,
            http_headers: { ...server.headers },
            ...(server.timeoutMs === undefined
              ? {}
              : { tool_timeout_sec: server.timeoutMs / 1000 }),
          }),
      default_tools_approval_mode: "prompt",
      ...(name === HUMANITY_MCP_SERVER
        ? { tools: humanityAutoTools }
        : existingTools === undefined
          ? {}
          : { tools: existingTools }),
    }
  }
  return servers
}

const mcpToolApproval = (
  meta: unknown,
): { readonly tool: string; readonly input: Record<string, unknown> } | undefined => {
  if (!isRecord(meta) || meta["codex_approval_kind"] !== "mcp_tool_call") return undefined
  const tool = meta["tool_name"]
  if (typeof tool !== "string" || tool === "") return undefined
  return { tool, input: isRecord(meta["tool_params"]) ? meta["tool_params"] : {} }
}

interface CodexTurn {
  id: string | undefined
  readonly done: Deferred.Deferred<void>
  readonly stopping: Deferred.Deferred<void>
  interrupt: boolean
}

export const startCodexRun =
  (connect: CodexConnect) =>
  (options: AgentRunOptions): Effect.Effect<AgentRun, never, Scope.Scope> =>
    Effect.gen(function* () {
      const outer = yield* Effect.scope
      const own = yield* Scope.fork(outer)
      const outbox = yield* Queue.unbounded<unknown, AgentRunError | Cause.Done>()
      const inbox = yield* Queue.unbounded<AgentUserMessage>()
      yield* Effect.addFinalizer(() => Queue.end(outbox))
      const emit = (event: unknown) => Queue.offer(outbox, event).pipe(Effect.asVoid)

      const patches = new Map<string, Pick<ThreadItem, "changes">>()
      const mcpCalls = new Map<string, ThreadItem>()
      const spawnedTurns = new Map<string, string>()
      const notes: Array<string> = []
      let model = options.model
      let effort = options.effort
      let defaultModel: string | undefined
      let defaultEffort: string | undefined
      let modelOverridden = options.model !== undefined
      let effortOverridden = options.effort !== undefined
      let server: AppServer | undefined
      let threadId: string | undefined
      let turn: CodexTurn | undefined
      let usage: (typeof TokenUsageUpdated.Type)["tokenUsage"] | undefined
      let usedBeforeTurn: TokenBreakdown | undefined
      let requests = 0
      const logUnreadable = makeLogUnreadable("Codex")

      // Runs in order with Codex's requests, for the agents it spawned as well:
      // their file changes are asked about under their own thread.
      const follow = ({ method, params }: ServerMessage) => {
        switch (method) {
          case "item/started": {
            const started = decodeItem(params)
            if (Option.isNone(started)) return
            const { item } = started.value
            if (item.type === "fileChange") patches.set(item.id, item)
            if (item.type === "mcpToolCall") mcpCalls.set(item.id, item)
            return
          }
          case "item/fileChange/patchUpdated": {
            const updated = decodePatchUpdated(params)
            if (Option.isSome(updated)) patches.set(updated.value.itemId, updated.value)
            return
          }
          case "item/completed": {
            const completed = decodeItem(params)
            if (Option.isNone(completed)) return
            patches.delete(completed.value.item.id)
            mcpCalls.delete(completed.value.item.id)
            return
          }
          case "turn/started":
          case "turn/completed": {
            const from = threadIdOf(params)
            if (from === undefined || threadId === undefined || from === threadId) return
            const spawned = method === "turn/started" ? decodeTurn(params) : Option.none()
            if (Option.isSome(spawned)) spawnedTurns.set(from, spawned.value.turn.id)
            else spawnedTurns.delete(from)
          }
        }
      }

      const runningMcpCall = (server: string, tool: string, input: Record<string, unknown>) => {
        const running = [...mcpCalls.values()].filter(
          (item) => item.server === server && item.tool === tool,
        )
        return (
          running.find((item) => isDeepStrictEqual(item.arguments ?? {}, input)) ?? running.at(-1)
        )?.id
      }

      const steer = (asked: unknown, message: string) =>
        Effect.suspend(() => {
          const during = turn
          const thread = threadIdOf(asked) ?? threadId
          const active = idIn(asked, "turnId") ?? during?.id
          const keep = Effect.sync(() => {
            if (during?.interrupt !== true) notes.push(message)
          })
          if (server === undefined || thread === undefined || active === undefined) return keep
          return server
            .request("turn/steer", {
              threadId: thread,
              expectedTurnId: active,
              input: [textInput(message)],
            })
            .pipe(
              Effect.asVoid,
              Effect.catch(() => keep),
            )
        })

      const approval = (
        asked: unknown,
        toolName: string,
        input: Record<string, unknown>,
        toolUseId: string,
      ) =>
        Effect.map(options.canUseTool({ toolName, input, toolUseId }), (decision): ServerReply =>
          decision.behavior === "allow"
            ? { result: { decision: "accept" } }
            : { result: { decision: "decline" }, afterwards: steer(asked, decision.message) },
        )

      const onRequest = (request: ServerMessage): Effect.Effect<ServerReply, CodexFailed> => {
        switch (request.method) {
          case "item/commandExecution/requestApproval": {
            const asked = decodeApproval(request.params)
            if (Option.isNone(asked)) {
              return Effect.as(logUnreadable(request.method, request.params), {
                result: { decision: "decline" },
                afterwards: steer(request.params, "NOT RUN: Humanity could not read this command."),
              })
            }
            const { itemId, approvalId, command, cwd, reason, kind } = asked.value
            const network = asked.value.networkApprovalContext
            const what =
              kind === "writeStdin"
                ? "Type into a command that is already running"
                : network == null
                  ? undefined
                  : `Connect to ${network.host}`
            const description =
              [what, reason ?? undefined].filter((part) => part !== undefined).join(": ") ||
              undefined
            return approval(
              request.params,
              SHELL_TOOL,
              {
                command: command ?? "",
                ...(typeof cwd === "string" ? { cwd } : {}),
                ...(description === undefined ? {} : { description }),
              },
              approvalId ?? itemId,
            )
          }
          case "item/fileChange/requestApproval": {
            const asked = decodeApproval(request.params)
            const changes = Option.isSome(asked)
              ? patches.get(asked.value.itemId)?.changes
              : undefined
            if (Option.isNone(asked) || changes === undefined) {
              return Effect.as(logUnreadable(request.method, request.params), {
                result: { decision: "decline" },
                afterwards: steer(
                  request.params,
                  "NOT APPLIED: Humanity could not read this file change.",
                ),
              })
            }
            return approval(request.params, PATCH_TOOL, patchInput(changes), asked.value.itemId)
          }
          case "item/tool/requestUserInput": {
            const asked = decodeUserInput(request.params)
            if (Option.isNone(asked) || asked.value.questions.length === 0) {
              return Effect.as(logUnreadable(request.method, request.params), {
                result: { answers: {} },
              })
            }
            const { itemId, questions } = asked.value
            const input = {
              questions: questions.map((question) => ({
                question: question.question,
                header: question.header,
                options: question.options ?? [],
              })),
            }
            return Effect.map(
              options.canUseTool({ toolName: QUESTION_TOOL, input, toolUseId: itemId }),
              (decision): ServerReply => {
                if (decision.behavior === "deny") {
                  return {
                    result: { answers: {} },
                    afterwards: steer(request.params, decision.message),
                  }
                }
                const given = (decision.updatedInput?.["answers"] ?? {}) as Record<string, unknown>
                const answers: Record<string, { answers: Array<string> }> = {}
                for (const question of questions) {
                  const answer = given[question.question]
                  if (typeof answer === "string") answers[question.id] = { answers: [answer] }
                }
                return { result: { answers } }
              },
            )
          }
          case "mcpServer/elicitation/request": {
            const asked = decodeElicitation(request.params)
            if (Option.isNone(asked)) {
              return Effect.as(logUnreadable(request.method, request.params), {
                result: { action: "decline", content: null, _meta: null },
              })
            }
            const { serverName, mode, message, url, requestedSchema, _meta } = asked.value
            const call = mcpToolApproval(_meta)
            if (call !== undefined) {
              return Effect.map(
                options.canUseTool({
                  toolName: `mcp__${serverName}__${call.tool}`,
                  input: call.input,
                  toolUseId:
                    runningMcpCall(serverName, call.tool, call.input) ??
                    `mcp-request-${++requests}`,
                }),
                (decision): ServerReply =>
                  decision.behavior === "allow"
                    ? { result: { action: "accept", content: {}, _meta: null } }
                    : {
                        result: { action: "decline", content: null, _meta: null },
                        afterwards: steer(request.params, decision.message),
                      },
              )
            }
            const normalizedMode = mode === "openai/form" || mode === "openaiForm" ? "form" : mode
            return Effect.map(
              answerMcpRequest(options, {
                id: `mcp-request-${++requests}`,
                server: serverName,
                mode: normalizedMode,
                message: message ?? "",
                url: url ?? undefined,
                schema: requestedSchema,
              }),
              (answer): ServerReply =>
                answer.action === "accept"
                  ? { result: { ...answer, _meta: null } }
                  : {
                      result: { action: "decline", content: null, _meta: null },
                      ...(answer.said === undefined
                        ? {}
                        : { afterwards: steer(request.params, answer.said) }),
                    },
            )
          }
          case "item/permissions/requestApproval":
            return Effect.succeed({ result: { permissions: {}, scope: "turn" } })
          case "execCommandApproval":
          case "applyPatchApproval":
            return Effect.succeed({ result: { decision: "denied" } })
          default:
            return Effect.andThen(
              logUnreadable(request.method, request.params),
              Effect.fail(
                new CodexFailed({ reason: `Humanity does not answer ${request.method}.` }),
              ),
            )
        }
      }

      const turnUsage = (): CodexTurnUsage | undefined => {
        if (usage === undefined) return undefined
        const now = usage.total
        const before = usedBeforeTurn
        return {
          inputTokens: now.inputTokens - (before?.inputTokens ?? 0),
          cachedInputTokens: now.cachedInputTokens - (before?.cachedInputTokens ?? 0),
          cacheWriteInputTokens:
            (now.cacheWriteInputTokens ?? 0) - (before?.cacheWriteInputTokens ?? 0),
          outputTokens: now.outputTokens - (before?.outputTokens ?? 0),
        }
      }

      const endTurn = Effect.suspend(() => {
        const ended = turn
        turn = undefined
        return ended === undefined ? Effect.void : Deferred.succeed(ended.done, undefined)
      })

      const serverMissing = (name: string, problem: string) =>
        options.onServerMissing?.(name, problem) ?? Effect.void

      const onNotification = ({ method, params }: ServerMessage) =>
        Effect.gen(function* () {
          const from = threadIdOf(params)
          if (from !== undefined && from !== threadId) return
          switch (method) {
            case "turn/started": {
              const started = decodeTurn(params)
              if (Option.isSome(started) && turn !== undefined) turn.id ??= started.value.turn.id
              return
            }
            case "model/rerouted": {
              const moved = Option.getOrUndefined(decodeRerouted(params))
              if (moved === undefined) return yield* logUnreadable(method, params)
              const { fromModel, toModel, reason } = moved
              const why =
                reason === "highRiskCyberActivity"
                  ? " It took the request for risky security work."
                  : ""
              return yield* options.onNotice?.(
                `Codex answers with ${toModel} this turn instead of ${fromModel}.${why}`,
              ) ?? Effect.void
            }
            case "thread/tokenUsage/updated": {
              const updated = decodeUsage(params)
              if (Option.isSome(updated)) usage = updated.value.tokenUsage
              return
            }
            case "item/started":
            case "item/completed":
            case "item/agentMessage/delta":
            case "item/commandExecution/outputDelta":
            case "item/reasoning/summaryTextDelta":
            case "item/reasoning/textDelta":
              return yield* emit(codexEvent(method, params))
            case "turn/plan/updated": {
              const updated = decodePlan(params)
              if (Option.isNone(updated)) return yield* logUnreadable(method, params)
              if (updated.value.plan.length === 0) return
              const plan = { id: `humanity-plan-${randomUUID()}`, plan: updated.value.plan }
              yield* emit(codexEvent(CODEX_PLAN_STARTED, plan))
              return yield* emit(codexEvent(CODEX_PLAN_COMPLETED, plan))
            }
            case "mcpServer/startupStatus/updated": {
              const updated = Option.getOrUndefined(decodeServerStatus(params))
              if (updated?.status !== "failed") return
              if (!Object.hasOwn(options.extensions.mcpServers, updated.name)) return
              return yield* serverMissing(updated.name, updated.error ?? "It did not start.")
            }
            case "turn/completed":
              yield* emit(codexEvent(method, params, turnUsage()))
              return yield* endTurn
          }
        })

      const interruptOne = (connected: AppServer, thread: string, turnId: string) =>
        connected
          .request("turn/interrupt", { threadId: thread, turnId })
          .pipe(Effect.timeoutOption("10 seconds"), Effect.ignore)

      // Stopped before its turn began: the messages must not run once Codex is up.
      const dropWaiting = Effect.flatMap(Queue.clear(inbox), (waiting) =>
        waiting.length === 0
          ? Effect.void
          : emit(
              codexEvent("turn/completed", {
                turn: { id: "", status: "interrupted", error: null, durationMs: 0 },
              }),
            ),
      )

      const interruptTurn = Effect.suspend(() => {
        const current = turn
        if (current === undefined) return dropWaiting
        current.interrupt = true
        const stopping = Deferred.succeed(current.stopping, undefined)
        const connected = server
        if (connected === undefined || threadId === undefined || current.id === undefined) {
          return stopping
        }
        return Effect.andThen(
          stopping,
          Effect.forEach(
            [[threadId, current.id] as const, ...spawnedTurns],
            ([thread, turnId]) => interruptOne(connected, thread, turnId),
            { concurrency: "unbounded", discard: true },
          ),
        )
      })

      const runTurn = (connected: AppServer, thread: string, message: AgentUserMessage) =>
        Effect.gen(function* () {
          const current: CodexTurn = {
            id: undefined,
            done: yield* Deferred.make<void>(),
            stopping: yield* Deferred.make<void>(),
            interrupt: false,
          }
          turn = current
          usedBeforeTurn = usage?.total
          const turnModel = model ?? (modelOverridden ? defaultModel : undefined)
          const turnEffort = effort ?? (effortOverridden ? defaultEffort : undefined)
          // Codex has no commands of its own over this connection, only this request.
          const compacts = commandIn(message.text, [COMPACT]) !== undefined
          const told = compacts ? [] : notes.splice(0)
          const running = Effect.gen(function* () {
            const started = yield* Effect.result(
              compacts
                ? connected.request("thread/compact/start", { threadId: thread })
                : connected.request("turn/start", {
                    threadId: thread,
                    input: codexUserInput(yield* withMentions(options.cwd, message), told),
                    approvalPolicy: APPROVAL_POLICY,
                    approvalsReviewer: APPROVALS_REVIEWER,
                    sandboxPolicy: { type: "dangerFullAccess" },
                    ...(turnModel === undefined ? {} : { model: turnModel }),
                    ...(turnEffort === undefined ? {} : { effort: turnEffort }),
                  }),
            )
            if (started._tag === "Failure") {
              notes.unshift(...told)
              yield* emit(
                codexEvent("turn/completed", {
                  turn: {
                    id: "",
                    status: "failed",
                    error: { message: started.failure.reason },
                    durationMs: 0,
                  },
                }),
              )
              return yield* endTurn
            }
            const named = decodeTurn(started.success)
            if (Option.isSome(named) && turn === current) turn.id ??= named.value.turn.id
            if (current.interrupt) yield* interruptTurn
            yield* Deferred.await(current.done)
          })
          const stuck = Deferred.await(current.stopping).pipe(
            Effect.andThen(Effect.sleep(CODEX_STOP_GRACE)),
            Effect.andThen(
              Effect.fail(
                new CodexFailed({
                  reason:
                    "Codex did not stop when asked, so Humanity closed it. Send a message to go on.",
                }),
              ),
            ),
          )
          yield* Effect.raceFirst(running, stuck)
        })

      const main = Effect.gen(function* () {
        const connected = yield* connect({
          cwd: options.cwd,
          codexHome: options.configDir,
          environment: options.environment,
          onRequest,
          onNotification: (message) => Effect.sync(() => follow(message)),
        })
        server = connected
        const configured = yield* connected
          .request("config/read", { includeLayers: false, cwd: options.cwd })
          .pipe(
            Effect.map(
              (response): Readonly<Record<string, unknown>> =>
                Option.getOrUndefined(decodeConfig(response))?.config.mcp_servers ?? {},
            ),
            Effect.orElseSucceed((): Readonly<Record<string, unknown>> => ({})),
          )
        const mcpServers = mcpServerConfig(options.extensions, configured)
        for (const [name, added] of Object.entries(options.extensions.mcpServers)) {
          if (added.type === "sse") {
            yield* serverMissing(name, "Codex cannot use servers that send events (SSE).")
          }
        }
        const settings = {
          cwd: options.cwd,
          approvalPolicy: APPROVAL_POLICY,
          approvalsReviewer: APPROVALS_REVIEWER,
          sandbox: "danger-full-access",
          developerInstructions: codexInstructions(options.offersOpenThread, options.workspace),
          config: {
            features: {
              ...NO_TYPING,
              ...(options.trustProjectSettings === true ? {} : { hooks: false }),
            },
            ...(Object.keys(mcpServers).length === 0 ? {} : { mcp_servers: mcpServers }),
            ...(options.skillsOff === undefined || options.skillsOff.length === 0
              ? {}
              : {
                  skills: {
                    config: options.skillsOff.map((name) => ({ name, enabled: false })),
                  },
                }),
          },
          ...(model === undefined ? {} : { model }),
        }
        const opening =
          options.resume === undefined
            ? connected.request("thread/start", {
                ...settings,
                ...(options.ephemeral === true ? { ephemeral: true } : {}),
              })
            : options.forkAt === undefined
              ? connected.request("thread/resume", {
                  threadId: options.resume,
                  excludeTurns: true,
                  ...settings,
                })
              : connected.request("thread/fork", {
                  threadId: options.resume,
                  lastTurnId: options.forkAt,
                  excludeTurns: true,
                  ...settings,
                })
        const opened = decodeThread(
          yield* opening.pipe(
            Effect.timeoutOrElse({
              duration: OPEN_TIMEOUT,
              orElse: () =>
                Effect.fail(
                  new CodexFailed({ reason: `Codex did not open the thread in ${OPEN_TIMEOUT}.` }),
                ),
            }),
          ),
        )
        if (Option.isNone(opened)) {
          return yield* new CodexFailed({ reason: "Codex did not say which thread it opened." })
        }
        const thread = opened.value.thread.id
        threadId = thread
        defaultModel = options.model === undefined ? opened.value.model : undefined
        defaultEffort =
          options.effort === undefined ? (opened.value.reasoningEffort ?? undefined) : undefined
        yield* emit(codexEvent(CODEX_READY, { threadId: thread, model: opened.value.model }))

        yield* connected.notifications.pipe(
          Stream.runForEach(onNotification),
          Effect.catch((error) => Queue.fail(outbox, new AgentRunError({ message: error.reason }))),
          Effect.forkIn(own),
        )
        while (true) yield* runTurn(connected, thread, yield* Queue.take(inbox))
      })

      yield* main.pipe(
        Effect.catch((error) =>
          Queue.fail(outbox, new AgentRunError({ message: error.reason })).pipe(
            Effect.andThen(Effect.forkIn(Scope.close(own, Exit.void), outer)),
          ),
        ),
        Scope.provide(own),
        Effect.forkIn(own),
      )

      const steerTurn = (message: AgentUserMessage) =>
        Effect.gen(function* () {
          const said = yield* withMentions(options.cwd, message)
          const active = turn?.id
          if (server === undefined || threadId === undefined || active === undefined) {
            return "rejected" as const
          }
          return yield* server
            .request("turn/steer", {
              threadId,
              expectedTurnId: active,
              input: codexUserInput(said),
            })
            .pipe(
              Effect.as("accepted" as const),
              Effect.orElseSucceed(() => "rejected" as const),
            )
        })

      return {
        messages: Stream.fromQueue(outbox),
        send: (message: AgentUserMessage) => Queue.offer(inbox, message).pipe(Effect.asVoid),
        steering: "native" as const,
        steer: steerTurn,
        interrupt: interruptTurn,
        setModel: (next: string | undefined) =>
          Effect.suspend(() => {
            if (next === undefined && modelOverridden && defaultModel === undefined) {
              return Effect.fail(
                new AgentRunError({
                  message: "Codex needs a fresh session to return to its default model.",
                }),
              )
            }
            model = next
            if (next !== undefined) modelOverridden = true
            return Effect.void
          }),
        setEffort: (next: ReasoningEffort | undefined) =>
          Effect.suspend(() => {
            if (next === undefined && effortOverridden && defaultEffort === undefined) {
              return Effect.fail(
                new AgentRunError({
                  message: "Codex needs a fresh session to return to its default reasoning effort.",
                }),
              )
            }
            effort = next
            if (next !== undefined) effortOverridden = true
            return Effect.void
          }),
        contextUsage: Effect.sync((): ContextUsage | undefined => {
          const window = usage?.modelContextWindow
          return usage === undefined || typeof window !== "number" || window <= 0
            ? undefined
            : { usedTokens: usage.last.totalTokens, maxTokens: window }
        }),
        planUsage: Effect.suspend(() =>
          server === undefined
            ? Effect.succeed(undefined)
            : readCodexPlanUsage(server).pipe(
                Effect.timeoutOption("10 seconds"),
                Effect.map(Option.getOrUndefined),
                Effect.orElseSucceed(() => undefined),
              ),
        ),
      } satisfies AgentRun
    })
