import {
  type ContextUsage,
  parseMcpToolName,
  type PlanUsage,
  QUESTION_TOOL,
  type ReasoningEffort,
} from "@humanity/contracts"
import {
  type Cause,
  Clock,
  Deferred,
  type Duration,
  Effect,
  Exit,
  Option,
  Queue,
  Scope,
  Stream,
} from "effect"
import { randomUUID } from "node:crypto"
import { pathToFileURL } from "node:url"
import { type AcpConnection, AcpFailed, type AgentMessage } from "../acp/Connection.ts"
import {
  ChunkUpdate,
  ConfigOption,
  ConfigOptionUpdate,
  ElicitationCreateRequest,
  type InitializeResponse,
  ModeUpdate,
  type PermissionOption,
  PermissionRequest,
  PromptResponse,
  PromptUsage,
  SessionResponse,
  type SessionModels,
  type SessionModes,
  CommandsUpdate,
  SessionUpdate,
  ToolCallFields,
  UsageUpdate,
} from "../acp/protocol.ts"
import {
  type AgentExtensions,
  type AgentMcpServer,
  type AgentRun,
  AgentRunError,
  type AgentRunOptions,
  type AgentUserMessage,
} from "./AgentRunner.ts"
import {
  ACP_READY,
  ACP_TEXT,
  ACP_TEXT_DELTA,
  ACP_THOUGHT,
  ACP_THOUGHT_DELTA,
  ACP_TOOL_COMPLETED,
  ACP_TOOL_STARTED,
  ACP_TURN_COMPLETED,
  acpEvent,
  acpToolCall,
  acpToolOutput,
  type AcpTurnCompleted,
  type NamedTool,
} from "./normalizeAcp.ts"
import { answerMcpRequest } from "./mcpRequest.ts"
import { makeLogUnreadable } from "./unreadable.ts"
import { decode, isRecord } from "../unknown.ts"
import { mentionedFiles } from "./mentions.ts"

export type AcpConnect = (options: {
  readonly configDir?: string | undefined
  readonly environment?: Readonly<Record<string, string>> | undefined
  readonly cwd: string
  readonly onRequest: (request: AgentMessage) => Effect.Effect<unknown, AcpFailed>
  readonly onNotification: (notification: AgentMessage) => Effect.Effect<void>
}) => Effect.Effect<AcpConnection, AcpFailed, Scope.Scope>

export type AcpUpdate = Readonly<Record<string, unknown>> & { readonly sessionUpdate: string }

export interface AcpRunContext {
  readonly cwd: string
  readonly configDir?: string | undefined
  readonly mcpServers: ReadonlyArray<string>
  readonly offersOpenThread: boolean
  readonly workspace?: string | undefined
}

export interface AcpProfile {
  readonly product: string
  readonly toolCall?: (call: ToolCallFields) => Effect.Effect<NamedTool | undefined>
  readonly steer?: (
    connection: AcpConnection,
    sessionId: string,
    message: string,
  ) => Effect.Effect<void, AcpFailed>
  readonly steerPrompt?: boolean
  readonly settings?: ReadonlyArray<{ readonly id: string; readonly value: string }>
  readonly lateModelOption?: string
  readonly update?: (update: AcpUpdate) => AcpUpdate | undefined
  readonly subtask?: (
    update: AcpUpdate,
  ) => { readonly id: string; readonly owner: boolean } | undefined
  readonly cancelHold?: {
    readonly started: (update: AcpUpdate) => boolean
    readonly atMost: Duration.Input
  }
  readonly review?: (request: unknown) => ReadonlyArray<string> | undefined
  readonly mode?: string
  readonly sessionMeta?: (agent: InitializeResponse) => Record<string, unknown> | undefined
  readonly forkMeta?: (messageId: string) => Record<string, unknown>
  readonly question?: (call: ToolCallFields) => boolean
  readonly planUsage?: () => Effect.Effect<PlanUsage | undefined>
  readonly instructionsInPrompt?: string | ((agent: InitializeResponse) => string | undefined)
}

interface OptionKind {
  readonly category: string
  readonly ids: ReadonlyArray<string>
}
const MODEL_OPTION: OptionKind = { category: "model", ids: ["model"] }
const EFFORT_OPTION: OptionKind = {
  category: "thought_level",
  ids: ["thought_level", "effortLevel", "effort", "reasoning_effort"],
}
const LATE_OPTIONS_WAIT = "2 seconds"
const OPEN_TIMEOUT = "2 minutes"
const SETTINGS_TIMEOUT = "30 seconds"
const STEER_TIMEOUT = "5 seconds"
export const ACP_STOP_GRACE = "15 seconds"

const decodeSession = decode(SessionResponse)
const decodeUpdate = decode(SessionUpdate)
const decodeCommands = decode(CommandsUpdate)
const decodeChunk = decode(ChunkUpdate)
const decodeToolCall = decode(ToolCallFields)
const decodeUsage = decode(UsageUpdate)
const decodeConfigUpdate = decode(ConfigOptionUpdate)
const decodePermission = decode(PermissionRequest)
const decodeElicitation = decode(ElicitationCreateRequest)
const decodePrompt = decode(PromptResponse)
const decodePromptUsage = decode(PromptUsage)
const decodeConfigOption = decode(ConfigOption)
const decodeModeUpdate = decode(ModeUpdate)

const CANCELLED = { outcome: { outcome: "cancelled" } }
const selected = (optionId: string) => ({ outcome: { outcome: "selected", optionId } })

// An option with a value Humanity cannot read stays listed, so that one that makes the agent
// ask is still written and checked.
const knownOptions = (listed: ReadonlyArray<unknown>): ReadonlyArray<ConfigOption> =>
  listed.flatMap((option) => {
    const known = decodeConfigOption(option)
    if (Option.isSome(known)) return [known.value]
    return isRecord(option) && typeof option["id"] === "string"
      ? [{ id: option["id"], currentValue: "" }]
      : []
  })

const rejectionIn = (params: unknown): unknown => {
  const offered = isRecord(params) && Array.isArray(params["options"]) ? params["options"] : []
  const reject = (offered as ReadonlyArray<unknown>).find(
    (option) => isRecord(option) && option["kind"] === "reject_once",
  )
  return isRecord(reject) && typeof reject["optionId"] === "string"
    ? selected(reject["optionId"])
    : CANCELLED
}

const within = <A, E>(
  effect: Effect.Effect<A, E>,
  duration: Duration.Input,
  reason: string,
): Effect.Effect<A, E | AcpFailed> =>
  Effect.timeoutOrElse(effect, {
    duration,
    orElse: () => Effect.fail(new AcpFailed({ reason })),
  })

const nameValues = (record: Readonly<Record<string, string>>) =>
  Object.entries(record).map(([name, value]) => ({ name, value }))

const acpTakes = (server: AgentMcpServer, agent: InitializeResponse) =>
  server.type === "stdio" || agent.agentCapabilities?.mcpCapabilities?.[server.type] === true

export const acpMcpServers = (
  extensions: AgentExtensions,
  agent: InitializeResponse,
): ReadonlyArray<unknown> => {
  const servers: Array<unknown> = []
  for (const [name, server] of Object.entries(extensions.mcpServers)) {
    if (server.type === "stdio") {
      servers.push({
        name,
        command: server.command,
        args: [...server.args],
        env: nameValues(server.env),
      })
    } else if (acpTakes(server, agent)) {
      servers.push({
        type: server.type,
        name,
        url: server.url,
        headers: nameValues(server.headers),
        ...(server.timeoutMs === undefined ? {} : { timeoutMs: server.timeoutMs }),
      })
    }
  }
  return servers
}

export const ACP_PLAN_TOOL = "TodoWrite"

const PLAN_STATUSES = new Set(["pending", "in_progress", "completed"])

export const acpPlanTodos = (
  update: Readonly<Record<string, unknown>>,
): ReadonlyArray<{ readonly content: string; readonly status: string }> | undefined => {
  const entries = update["entries"]
  if (!Array.isArray(entries)) return undefined
  return entries.flatMap((entry: unknown) => {
    if (!isRecord(entry) || typeof entry["content"] !== "string") return []
    const status = typeof entry["status"] === "string" ? entry["status"] : "pending"
    return [
      {
        content: entry["content"],
        status: PLAN_STATUSES.has(status) ? status : "pending",
      },
    ]
  })
}

export interface AcpFileLink {
  readonly uri: string
  readonly name: string
}

export const acpFileLinks = (
  cwd: string,
  mentions: ReadonlyArray<string>,
): Effect.Effect<ReadonlyArray<AcpFileLink>> =>
  Effect.map(
    mentionedFiles(
      cwd,
      mentions.filter((name) => !name.endsWith("/")),
    ),
    (files) =>
      files.flatMap((file) =>
        file.folder ? [] : [{ uri: pathToFileURL(file.path).href, name: file.name }],
      ),
  )

export const acpPrompt = (
  message: AgentUserMessage,
  options: {
    readonly images: boolean
    readonly embeddedContext?: boolean
    readonly notes?: ReadonlyArray<string>
    readonly links?: ReadonlyArray<AcpFileLink>
  },
): ReadonlyArray<unknown> => {
  const images: Array<unknown> = []
  const resources: Array<unknown> = []
  let text = message.text
  for (const file of message.attachments) {
    switch (file.kind) {
      case "image":
        if (options.images) {
          images.push({ type: "image", data: file.base64, mimeType: file.mediaType })
        } else {
          text += `\n\n[The image ${file.name} was attached, but this agent cannot read images.]`
        }
        break
      case "text":
        text += `\n\n<file name="${file.name}">\n${file.text}\n</file>`
        break
      case "pdf":
        if (options.embeddedContext === true) {
          resources.push({
            type: "resource",
            resource: {
              uri: `file:///${encodeURIComponent(file.name)}`,
              mimeType: "application/pdf",
              blob: file.base64,
            },
          })
        } else {
          text += `\n\n[The PDF ${file.name} was attached, but this agent cannot read PDF files.]`
        }
        break
    }
  }
  const notes = options.notes ?? []
  if (notes.length > 0) {
    text = `[About calls that were declined in your last turn]\n${notes.join("\n")}\n\n${text}`
  }
  const links = (options.links ?? []).map((link) => ({ type: "resource_link", ...link }))
  return [...images, ...resources, { type: "text", text }, ...links]
}

export const acpOptionValues = (option: ConfigOption): ReadonlyArray<string> | undefined => {
  if (!Array.isArray(option.options)) return undefined
  const values: Array<string> = []
  for (const entry of option.options as ReadonlyArray<unknown>) {
    if (!isRecord(entry)) continue
    if (typeof entry["value"] === "string") values.push(entry["value"])
    else if (Array.isArray(entry["options"])) {
      for (const choice of entry["options"] as ReadonlyArray<unknown>) {
        if (isRecord(choice) && typeof choice["value"] === "string") values.push(choice["value"])
      }
    }
  }
  return values
}

const mergeMeta = (known: unknown, update: unknown): unknown => {
  if (!isRecord(known) || !isRecord(update)) return update
  const merged: Record<string, unknown> = { ...known }
  for (const [key, value] of Object.entries(update)) merged[key] = mergeMeta(known[key], value)
  return merged
}

const merge = (known: ToolCallFields | undefined, update: ToolCallFields): ToolCallFields => {
  if (known === undefined) return update
  const merged: Record<string, unknown> = { ...known }
  for (const [key, value] of Object.entries(update)) {
    if (value === undefined || value === null) continue
    merged[key] = key === "_meta" ? mergeMeta(merged[key], value) : value
  }
  return merged as unknown as ToolCallFields
}

interface TrackedTool {
  fields: ToolCallFields
  started: boolean
  parent: string | null
}

interface Turn {
  readonly cancelled: Deferred.Deferred<void>
  readonly begun: Deferred.Deferred<void>
  prompted: boolean
}

export const startAcpRun =
  (connect: AcpConnect, makeProfile: (run: AcpRunContext) => AcpProfile) =>
  (options: AgentRunOptions): Effect.Effect<AgentRun, never, Scope.Scope> =>
    Effect.gen(function* () {
      const profile = makeProfile({
        cwd: options.cwd,
        configDir: options.configDir,
        mcpServers: Object.keys(options.extensions.mcpServers),
        offersOpenThread: options.offersOpenThread,
        workspace: options.workspace,
      })
      const { product } = profile
      const logUnreadable = makeLogUnreadable(product)
      const outer = yield* Effect.scope
      const own = yield* Scope.fork(outer)
      const outbox = yield* Queue.unbounded<unknown, AgentRunError | Cause.Done>()
      const inbox = yield* Queue.unbounded<AgentUserMessage>()
      yield* Effect.addFinalizer(() => Queue.end(outbox))
      const emit = (method: string, params: unknown) =>
        Queue.offer(outbox, acpEvent(method, params)).pipe(Effect.asVoid)

      const tools = new Map<string, TrackedTool>()
      const finished = new Set<string>()
      const subtasks = new Map<string, string>()
      const allowed = new Set<string>()
      const notes: Array<string> = []
      let model = options.model
      let effort = options.effort
      let defaultModel: string | undefined
      let defaultEffort: string | undefined
      let modelOverridden = options.model !== undefined
      let effortOverridden = options.effort !== undefined
      let connection: AcpConnection | undefined
      let sessionId: string | undefined
      let replaying = false
      let configOptions: ReadonlyArray<ConfigOption> = []
      let modes: SessionModes | undefined
      let models: SessionModels | undefined
      let configWaiters: Array<Deferred.Deferred<void>> = []
      let context: ContextUsage | undefined
      let pendingInstructions: string | undefined
      let turn: Turn | undefined
      const planRun = randomUUID()
      let plans = 0
      let text = ""
      let thought = ""
      let textMessageId: string | undefined
      let thoughtMessageId: string | undefined
      let lastMessageId: string | undefined

      const setConfigOptions = (now: ReadonlyArray<ConfigOption>) =>
        Effect.suspend(() => {
          configOptions = now
          const waiting = configWaiters
          configWaiters = []
          return Effect.forEach(waiting, (waiter) => Deferred.succeed(waiter, undefined), {
            discard: true,
          })
        })

      const flushThought = Effect.suspend(() => {
        const said = thought
        const messageId = thoughtMessageId
        thought = ""
        thoughtMessageId = undefined
        return said === ""
          ? Effect.void
          : emit(ACP_THOUGHT, {
              text: said,
              ...(messageId === undefined ? {} : { messageId }),
            })
      })
      const flushText = Effect.suspend(() => {
        const said = text
        const messageId = textMessageId
        text = ""
        textMessageId = undefined
        return said === ""
          ? Effect.void
          : emit(ACP_TEXT, {
              text: said,
              ...(messageId === undefined ? {} : { messageId }),
            })
      })
      const flush = Effect.andThen(flushThought, flushText)

      const named = (call: ToolCallFields): Effect.Effect<NamedTool> =>
        profile.toolCall === undefined
          ? Effect.sync(() => acpToolCall(call))
          : Effect.map(profile.toolCall(call), (own) => own ?? acpToolCall(call))

      const track = (update: ToolCallFields, parent: string | null = null): TrackedTool => {
        const known = tools.get(update.toolCallId)
        const tool = known ?? { fields: update, started: false, parent }
        tool.fields = merge(known?.fields, update)
        tools.set(update.toolCallId, tool)
        return tool
      }

      const startTool = (tool: TrackedTool) =>
        Effect.gen(function* () {
          if (tool.started) return
          tool.started = true
          const { toolCallId } = tool.fields
          const call = yield* named(tool.fields)
          yield* flush
          yield* emit(ACP_TOOL_STARTED, {
            toolCallId,
            ...call,
            parent: tool.parent,
            call: tool.fields,
          })
        })

      const finishTool = (tool: TrackedTool, content: string, isError: boolean) =>
        Effect.suspend(() => {
          const { toolCallId } = tool.fields
          tools.delete(toolCallId)
          finished.add(toolCallId)
          for (const [id, owner] of subtasks) if (owner === toolCallId) subtasks.delete(id)
          return emit(ACP_TOOL_COMPLETED, {
            toolCallId,
            content,
            isError,
            parent: tool.parent,
            call: tool.fields,
          })
        })

      const onToolCall = (update: ToolCallFields, parent: string | null) =>
        Effect.gen(function* () {
          if (finished.has(update.toolCallId)) return
          const tool = track(update, parent)
          const { status } = tool.fields
          if (status !== "in_progress" && status !== "completed" && status !== "failed") return
          yield* startTool(tool)
          if (status === "in_progress") return
          yield* finishTool(tool, acpToolOutput(tool.fields), status === "failed")
        })

      const steerWith = (message: string) =>
        Effect.suspend(() =>
          profile.steer === undefined || connection === undefined || sessionId === undefined
            ? Effect.fail(new AcpFailed({ reason: `${product} takes no message while it works.` }))
            : within(
                profile.steer(connection, sessionId, message),
                STEER_TIMEOUT,
                `${product} did not take the message.`,
              ),
        )

      // The agent waits for Humanity's answer meanwhile, so this must not wait on the agent for long.
      const explain = (message: string) =>
        steerWith(message).pipe(Effect.catch(() => Effect.sync(() => void notes.push(message))))

      const cancelledTurn = Effect.suspend(() =>
        turn === undefined ? Effect.never : Effect.as(Deferred.await(turn.cancelled), undefined),
      )

      const askQuestion = (toolCall: ToolCallFields, offered: ReadonlyArray<PermissionOption>) =>
        Effect.gen(function* () {
          const question = toolCall.title?.trim() || "Choose an option."
          const choices = offered
            .filter((entry) => entry.optionId !== "")
            .map((entry) => ({
              optionId: entry.optionId,
              label: entry.name?.trim() || entry.optionId,
            }))
          const decision = yield* Effect.raceFirst(
            options.canUseTool({
              toolName: QUESTION_TOOL,
              input: {
                questions: [
                  {
                    question,
                    header: "Question",
                    options: choices.map((choice) => ({ label: choice.label })),
                  },
                ],
              },
              toolUseId: toolCall.toolCallId,
            }),
            cancelledTurn,
          )
          if (decision === undefined) return CANCELLED
          if (decision.behavior === "deny") {
            yield* explain(decision.message)
            return CANCELLED
          }
          const given = decision.updatedInput?.["answers"]
          const answer = isRecord(given) ? given[question] : undefined
          const picked = choices.find((choice) => choice.label === answer)
          if (picked !== undefined) return selected(picked.optionId)
          if (typeof answer === "string" && answer.trim() !== "") {
            yield* explain(
              `The human answered your question "${question}" in their own words, since ${product} only takes one of its choices: ${answer}`,
            )
          }
          return CANCELLED
        })

      const onPermission = (params: unknown) =>
        Effect.gen(function* () {
          const asked = decodePermission(params)
          if (sessionId === undefined) return CANCELLED
          if (Option.isNone(asked)) {
            yield* logUnreadable("session/request_permission", params)
            yield* explain("NOT RUN: Humanity could not read what this call would do.")
            return rejectionIn(params)
          }
          const { toolCall, options: offered } = asked.value
          if (profile.question?.(toolCall) === true) return yield* askQuestion(toolCall, offered)
          const option = (kind: string) => offered.find((entry) => entry.kind === kind)?.optionId

          const reviewed = profile.review?.(params)
          const allowOnce = option("allow_once")
          if (
            reviewed !== undefined &&
            reviewed.length > 0 &&
            reviewed.every((id) => allowed.has(id)) &&
            allowOnce !== undefined
          ) {
            return selected(allowOnce)
          }

          finished.delete(toolCall.toolCallId)
          const tool = track(toolCall)
          yield* startTool(tool)

          const decision = yield* Effect.raceFirst(
            Effect.flatMap(named(tool.fields), (call) =>
              options.canUseTool({ ...call, toolUseId: toolCall.toolCallId }),
            ),
            cancelledTurn,
          )
          if (decision === undefined) return CANCELLED
          const settle = (outcome: string) =>
            reviewed === undefined ? Effect.void : finishTool(tool, outcome, false)
          if (decision.behavior === "deny") {
            yield* explain(decision.message)
            yield* settle("Rejected.")
            const reject = option("reject_once")
            return reject === undefined ? CANCELLED : selected(reject)
          }
          if (allowOnce === undefined) {
            yield* explain(
              `NOT RUN: ${product} offered no way to allow this call once, and Humanity does not save permissions with ${product}.`,
            )
            yield* settle("Not answered.")
            return CANCELLED
          }
          allowed.add(toolCall.toolCallId)
          yield* settle("Accepted.")
          return selected(allowOnce)
        })

      const elicitationServer = (
        toolCallId: string | null | undefined,
        meta: unknown,
      ): Effect.Effect<string> =>
        Effect.gen(function* () {
          if (isRecord(meta)) {
            const direct = meta["serverName"] ?? meta["server"]
            if (typeof direct === "string" && direct.trim() !== "") return direct.trim()
          }
          if (typeof toolCallId === "string" && toolCallId !== "") {
            const tracked = tools.get(toolCallId)
            if (tracked !== undefined) {
              const call = yield* named(tracked.fields)
              const parsed = parseMcpToolName(call.toolName)
              if (parsed !== undefined) return parsed.server
            }
          }
          return product
        })

      const onElicitation = (params: unknown) =>
        Effect.gen(function* () {
          if (sessionId === undefined) return { action: "cancel" }
          const asked = decodeElicitation(params)
          if (Option.isNone(asked)) {
            yield* logUnreadable("elicitation/create", params)
            return { action: "decline" }
          }
          const { elicitationId, toolCallId, mode, message, url, requestedSchema, _meta } =
            asked.value
          const server = yield* elicitationServer(toolCallId, _meta)
          const id = elicitationId ?? toolCallId ?? `elicitation-${randomUUID()}`
          const answer = yield* Effect.raceFirst(
            answerMcpRequest(options, {
              id,
              server,
              mode: mode ?? undefined,
              message,
              url: url ?? undefined,
              schema: requestedSchema,
            }),
            cancelledTurn,
          )
          if (answer === undefined) return { action: "cancel" }
          if (answer.action === "accept") {
            return answer.content === null
              ? { action: "accept" }
              : { action: "accept", content: answer.content }
          }
          if (answer.said !== undefined) yield* explain(answer.said)
          return { action: "decline" }
        })

      const onRequest = (request: AgentMessage): Effect.Effect<unknown, AcpFailed> =>
        request.method === "session/request_permission"
          ? onPermission(request.params)
          : request.method === "elicitation/create"
            ? onElicitation(request.params)
            : Effect.fail(
                new AcpFailed({
                  reason: `Humanity does not answer ${request.method}.`,
                  unsupported: true,
                }),
              )

      const onNotification = ({ method, params }: AgentMessage) =>
        Effect.gen(function* () {
          if (method !== "session/update") return
          const notified = decodeUpdate(params)
          if (Option.isNone(notified)) return yield* logUnreadable(method, params)
          const raw = (params as { readonly update: AcpUpdate }).update
          if (raw.sessionUpdate === "available_commands_update") {
            // Some say it before the session's own id has come back.
            if (sessionId !== undefined && notified.value.sessionId !== sessionId) return
            const offered = decodeCommands(raw)
            if (Option.isNone(offered)) return yield* logUnreadable(raw.sessionUpdate, raw)
            return yield* options.onCommands?.(
              offered.value.availableCommands.map(({ name, description, input }) => ({
                name: name.replace(/^\//, ""),
                description: description ?? "",
                hint: input?.hint ?? "",
              })),
            ) ?? Effect.void
          }
          if (notified.value.sessionId !== sessionId) {
            // A sub-agent's session: only what it asked Humanity about is shown here.
            const call = Option.getOrUndefined(decodeToolCall(raw))
            if (raw.sessionUpdate !== "tool_call_update" || call === undefined) return
            return tools.has(call.toolCallId) ? yield* onToolCall(call, null) : undefined
          }
          if (raw.sessionUpdate === "current_mode_update") {
            const changed = decodeModeUpdate(raw)
            if (Option.isSome(changed) && modes !== undefined) {
              modes = { ...modes, currentModeId: changed.value.currentModeId }
            }
            return
          }
          if (raw.sessionUpdate === "config_option_update") {
            const changed = decodeConfigUpdate(raw)
            if (Option.isSome(changed)) {
              yield* setConfigOptions(knownOptions(changed.value.configOptions))
            }
            return
          }
          if (replaying) return
          if (turn !== undefined && profile.cancelHold?.started(raw) === true) {
            yield* Deferred.succeed(turn.begun, undefined)
          }
          const update = profile.update === undefined ? raw : profile.update(raw)
          if (update === undefined) return
          const subtask = profile.subtask?.(update)
          const inSubtask = subtask !== undefined && !subtask.owner
          switch (update.sessionUpdate) {
            case "agent_message_chunk": {
              const said = decodeChunk(update)
              if (Option.isNone(said)) return yield* logUnreadable(update.sessionUpdate, update)
              const chunk = said.value.content.text ?? ""
              if (chunk === "" || inSubtask) return
              yield* flushThought
              if (typeof said.value.messageId === "string" && said.value.messageId !== "") {
                textMessageId = said.value.messageId
                lastMessageId = said.value.messageId
              }
              text += chunk
              return yield* emit(ACP_TEXT_DELTA, { text: chunk })
            }
            case "agent_thought_chunk": {
              const said = decodeChunk(update)
              if (Option.isNone(said)) return yield* logUnreadable(update.sessionUpdate, update)
              const chunk = said.value.content.text ?? ""
              if (chunk === "" || inSubtask) return
              yield* flushText
              if (typeof said.value.messageId === "string" && said.value.messageId !== "") {
                thoughtMessageId = said.value.messageId
                lastMessageId = said.value.messageId
              }
              thought += chunk
              return yield* emit(ACP_THOUGHT_DELTA, { text: chunk })
            }
            case "tool_call":
            case "tool_call_update": {
              const call = decodeToolCall(update)
              if (Option.isNone(call)) return yield* logUnreadable(update.sessionUpdate, update)
              if (subtask?.owner === true) subtasks.set(subtask.id, call.value.toolCallId)
              return yield* onToolCall(
                call.value,
                inSubtask ? (subtasks.get(subtask.id) ?? null) : null,
              )
            }
            case "plan": {
              if (inSubtask) return
              const todos = acpPlanTodos(update)
              if (todos === undefined) return yield* logUnreadable(update.sessionUpdate, update)
              plans += 1
              const toolCallId = `humanity-plan-${planRun}-${plans}`
              yield* flush
              yield* emit(ACP_TOOL_STARTED, {
                toolCallId,
                toolName: ACP_PLAN_TOOL,
                input: { todos },
                parent: null,
                call: { toolCallId },
              })
              return yield* emit(ACP_TOOL_COMPLETED, {
                toolCallId,
                content: "",
                isError: false,
                parent: null,
                call: { toolCallId },
              })
            }
            case "usage_update": {
              const usage = decodeUsage(update)
              if (Option.isSome(usage) && usage.value.size > 0) {
                context = { usedTokens: usage.value.used, maxTokens: usage.value.size }
              }
              return
            }
          }
        })

      const optionFor = (kind: OptionKind) =>
        configOptions.find((option) => option.category === kind.category) ??
        configOptions.find((option) => kind.ids.includes(option.id))

      const setOption = (connected: AcpConnection, session: string, id: string, value: string) =>
        Effect.gen(function* () {
          const response = yield* connected.request("session/set_config_option", {
            sessionId: session,
            configId: id,
            value,
          })
          const now = Option.getOrUndefined(decodeSession(response))?.configOptions
          if (now !== null && now !== undefined) {
            yield* setConfigOptions(knownOptions(now))
          } else if (configOptions.some((option) => option.id === id)) {
            yield* setConfigOptions(
              configOptions.map((option) =>
                option.id === id ? { ...option, currentValue: value } : option,
              ),
            )
          }
        })

      const awaitOption = (kind: OptionKind) =>
        Effect.gen(function* () {
          while (optionFor(kind) === undefined) {
            const changed = yield* Deferred.make<void>()
            configWaiters.push(changed)
            yield* Deferred.await(changed)
          }
        }).pipe(Effect.timeoutOption(LATE_OPTIONS_WAIT), Effect.asVoid)

      const chooseModel = (connected: AcpConnection, session: string) =>
        Effect.gen(function* () {
          const target = model ?? (modelOverridden ? defaultModel : undefined)
          if (target === undefined) return false
          const option = optionFor(MODEL_OPTION)
          const id = option?.id ?? profile.lateModelOption
          if (id !== undefined) {
            if (option?.currentValue === target) return false
            yield* setOption(connected, session, id, target)
            return true
          }
          if (models === undefined || models.currentModelId === target) return false
          yield* connected.request("session/set_model", { sessionId: session, modelId: target })
          models = { ...models, currentModelId: target }
          return true
        })

      const chooseEffort = (connected: AcpConnection, session: string, modelWritten: boolean) =>
        Effect.gen(function* () {
          const target = effort ?? (effortOverridden ? defaultEffort : undefined)
          if (target === undefined) return
          if (modelWritten && profile.lateModelOption !== undefined) {
            yield* awaitOption(EFFORT_OPTION)
          }
          const option = optionFor(EFFORT_OPTION)
          if (option === undefined || option.currentValue === target) return
          const offered = acpOptionValues(option)
          if (offered !== undefined && offered.length > 0 && !offered.includes(target)) return
          yield* setOption(connected, session, option.id, target)
        })

      const holdSettings = (connected: AcpConnection, session: string) =>
        Effect.forEach(
          profile.settings ?? [],
          (setting) =>
            Effect.gen(function* () {
              const listed = configOptions.find((option) => option.id === setting.id)
              if (listed?.currentValue === setting.value) return
              const set = setOption(connected, session, setting.id, setting.value)
              if (listed === undefined) return yield* Effect.ignore(set)
              yield* set.pipe(
                Effect.mapError(
                  (error) =>
                    new AcpFailed({
                      reason: `${product} could not be set to ask before it acts (${setting.id}): ${error.reason}`,
                    }),
                ),
              )
              const now = configOptions.find((option) => option.id === setting.id)
              if (now !== undefined && now.currentValue !== setting.value) {
                return yield* new AcpFailed({
                  reason: `${product} did not keep the setting that makes it ask before it acts (${setting.id}).`,
                })
              }
            }),
          { discard: true },
        )

      const holdMode = (connected: AcpConnection, session: string) =>
        Effect.gen(function* () {
          const wanted = profile.mode
          if (wanted === undefined || modes === undefined || modes.currentModeId === wanted) return
          const asOption = configOptions.find(
            (option) => option.category === "mode" || option.id === "mode",
          )
          if (asOption?.currentValue === wanted) return
          if (!modes.availableModes.some((mode) => mode.id === wanted)) {
            return yield* new AcpFailed({
              reason: `${product} offers no mode that asks before it acts (${wanted}).`,
            })
          }
          yield* connected.request("session/set_mode", { sessionId: session, modeId: wanted }).pipe(
            Effect.mapError(
              (error) =>
                new AcpFailed({
                  reason: `${product} could not be set to ask before it acts (${wanted}): ${error.reason}`,
                }),
            ),
          )
          modes = { ...modes, currentModeId: wanted }
        })

      const holdAll = (connected: AcpConnection, session: string) =>
        Effect.andThen(holdSettings(connected, session), holdMode(connected, session))

      // Stopped before its turn began: the messages must not run once the agent is up.
      const dropWaiting = Effect.flatMap(Queue.clear(inbox), (waiting) =>
        waiting.length === 0
          ? Effect.void
          : emit(ACP_TURN_COMPLETED, {
              stopReason: "cancelled",
              error: null,
              durationMs: 0,
              usage: null,
            } satisfies AcpTurnCompleted),
      )

      const interruptTurn = Effect.suspend(() => {
        const current = turn
        if (current === undefined) return dropWaiting
        const stop = Deferred.succeed(current.cancelled, undefined)
        const connected = connection
        if (!current.prompted || connected === undefined || sessionId === undefined) return stop
        const cancel = connected.notify("session/cancel", { sessionId })
        const hold = profile.cancelHold
        if (hold === undefined) return Effect.andThen(stop, cancel)
        return Effect.andThen(
          stop,
          Deferred.await(current.begun).pipe(
            Effect.timeoutOption(hold.atMost),
            Effect.andThen(Effect.suspend(() => (turn === current ? cancel : Effect.void))),
            Effect.forkIn(own),
          ),
        )
      })

      const runTurn = (connected: AcpConnection, session: string, message: AgentUserMessage) =>
        Effect.gen(function* () {
          const current: Turn = {
            cancelled: yield* Deferred.make<void>(),
            begun: yield* Deferred.make<void>(),
            prompted: false,
          }
          turn = current
          finished.clear()
          lastMessageId = undefined
          const startedAt = yield* Clock.currentTimeMillis
          const told = notes.splice(0)
          const instructions = pendingInstructions
          const stuck = new AcpFailed({
            reason: `${product} did not stop when asked, so Humanity closed it. Send a message to go on.`,
          })
          const answered = yield* Effect.result(
            Effect.gen(function* () {
              yield* within(
                Effect.gen(function* () {
                  yield* holdAll(connected, session)
                  const modelWritten = yield* chooseModel(connected, session)
                  yield* Effect.ignore(chooseEffort(connected, session, modelWritten))
                }),
                SETTINGS_TIMEOUT,
                `${product} did not take this thread's settings within ${SETTINGS_TIMEOUT}.`,
              )
              const links = yield* acpFileLinks(options.cwd, message.mentions ?? [])
              if (yield* Deferred.isDone(current.cancelled)) return { stopReason: "cancelled" }
              current.prompted = true
              return yield* connected.request("session/prompt", {
                sessionId: session,
                prompt: acpPrompt(
                  instructions === undefined
                    ? message
                    : {
                        ...message,
                        text: `<humanity-instructions>\n${instructions}\n</humanity-instructions>\n\n${message.text}`,
                      },
                  {
                    images: connected.agent.agentCapabilities?.promptCapabilities?.image === true,
                    embeddedContext:
                      connected.agent.agentCapabilities?.promptCapabilities?.embeddedContext ===
                      true,
                    notes: told,
                    links,
                  },
                ),
              })
            }).pipe(
              Effect.raceFirst(
                Deferred.await(current.cancelled).pipe(
                  Effect.andThen(Effect.sleep(ACP_STOP_GRACE)),
                  Effect.andThen(Effect.fail(stuck)),
                ),
              ),
            ),
          )
          const prompted =
            answered._tag === "Success"
              ? Option.getOrUndefined(decodePrompt(answered.success))
              : undefined
          const completed = prompted?.stopReason === "end_turn"
          yield* flush
          for (const tool of [...tools.values()]) {
            if (!tool.started) continue
            const said = acpToolOutput(tool.fields)
            yield* finishTool(
              tool,
              said === "" && !completed ? "The turn ended before this finished." : said,
              !completed,
            )
          }
          tools.clear()
          subtasks.clear()
          allowed.clear()
          turn = undefined
          if (!current.prompted) notes.unshift(...told)
          else pendingInstructions = undefined
          if (answered._tag === "Failure" && answered.failure === stuck) return yield* stuck
          const usage = Option.getOrUndefined(decodePromptUsage(prompted?.usage))
          const turnMessageId = lastMessageId
          lastMessageId = undefined
          yield* emit(ACP_TURN_COMPLETED, {
            stopReason:
              prompted?.stopReason ?? (answered._tag === "Success" ? "end_turn" : "failed"),
            error: answered._tag === "Failure" ? answered.failure.reason : null,
            durationMs: (yield* Clock.currentTimeMillis) - startedAt,
            usage:
              usage === undefined
                ? null
                : {
                    inputTokens: usage.inputTokens,
                    outputTokens: usage.outputTokens,
                    cachedReadTokens: usage.cachedReadTokens ?? 0,
                    cachedWriteTokens: usage.cachedWriteTokens ?? 0,
                  },
            ...(turnMessageId === undefined ? {} : { messageId: turnMessageId }),
          })
        })

      const reopen = (
        connected: AcpConnection,
        session: string,
        settings: Record<string, unknown>,
        fork: boolean,
      ) =>
        Effect.gen(function* () {
          const can = connected.agent.agentCapabilities
          if (fork) {
            const forks =
              can?.sessionCapabilities?.fork !== undefined && can.sessionCapabilities.fork !== null
            if (!forks) {
              return yield* new AcpFailed({
                reason: `${product} cannot fork an existing session.`,
              })
            }
            const extraMeta =
              options.forkAt !== undefined && options.forkAt !== ""
                ? profile.forkMeta?.(options.forkAt)
                : undefined
            const mergedMeta =
              extraMeta === undefined ? settings["_meta"] : mergeMeta(settings["_meta"], extraMeta)
            const response = yield* connected.request("session/fork", {
              sessionId: session,
              ...settings,
              ...(mergedMeta === undefined ? {} : { _meta: mergedMeta }),
            })
            return Option.getOrUndefined(decodeSession(response))
          }
          const resumes =
            can?.sessionCapabilities?.resume !== undefined &&
            can.sessionCapabilities.resume !== null
          if (!resumes && can?.loadSession !== true) {
            return yield* new AcpFailed({
              reason: `${product} cannot reopen a conversation it has closed. Start a new thread.`,
            })
          }
          sessionId = session
          replaying = true
          const response = yield* connected
            .request(resumes ? "session/resume" : "session/load", {
              sessionId: session,
              ...settings,
            })
            .pipe(Effect.ensuring(Effect.sync(() => void (replaying = false))))
          return Option.getOrUndefined(decodeSession(response))
        })

      const main = Effect.gen(function* () {
        const connected = yield* connect({
          cwd: options.cwd,
          configDir: options.configDir,
          environment: options.environment,
          onRequest,
          onNotification,
        })
        connection = connected
        if (options.resume === undefined && profile.instructionsInPrompt !== undefined) {
          pendingInstructions =
            typeof profile.instructionsInPrompt === "function"
              ? profile.instructionsInPrompt(connected.agent)
              : profile.instructionsInPrompt
        }
        for (const [name, added] of Object.entries(options.extensions.mcpServers)) {
          if (!acpTakes(added, connected.agent)) {
            yield* options.onServerMissing?.(
              name,
              `${product} cannot use remote servers of this kind.`,
            ) ?? Effect.void
          }
        }
        const meta = profile.sessionMeta?.(connected.agent)
        const settings = {
          cwd: options.cwd,
          mcpServers: acpMcpServers(options.extensions, connected.agent),
          ...(meta === undefined ? {} : { _meta: meta }),
        }
        const forking = options.resume !== undefined && options.forkAt !== undefined
        const opened = yield* within(
          options.resume === undefined
            ? Effect.map(connected.request("session/new", settings), (response) =>
                Option.getOrUndefined(decodeSession(response)),
              )
            : reopen(connected, options.resume, settings, forking),
          OPEN_TIMEOUT,
          `${product} did not open the session in ${OPEN_TIMEOUT}.`,
        )
        const session = forking
          ? (opened?.sessionId ?? undefined)
          : (options.resume ?? opened?.sessionId ?? undefined)
        if (session === undefined) {
          return yield* new AcpFailed({ reason: `${product} did not say which session it opened.` })
        }
        sessionId = session
        const closes = connected.agent.agentCapabilities?.sessionCapabilities?.close
        if (closes !== undefined && closes !== null) {
          yield* Effect.addFinalizer(() =>
            connected
              .request("session/close", { sessionId: session })
              .pipe(Effect.timeoutOption("2 seconds"), Effect.ignore),
          )
        }
        const listed = opened?.configOptions
        if (listed !== null && listed !== undefined) {
          yield* setConfigOptions(knownOptions(listed))
        }
        modes = opened?.modes ?? undefined
        models = opened?.models ?? undefined
        yield* within(
          holdAll(connected, session),
          SETTINGS_TIMEOUT,
          `${product} did not take this thread's settings within ${SETTINGS_TIMEOUT}.`,
        )
        const running = optionFor(MODEL_OPTION)?.currentValue ?? models?.currentModelId
        const runningEffort = optionFor(EFFORT_OPTION)?.currentValue
        if (typeof running === "string" && running !== "") defaultModel = running
        if (typeof runningEffort === "string" && runningEffort !== "") defaultEffort = runningEffort
        yield* emit(ACP_READY, {
          sessionId: session,
          model: model ?? (typeof running === "string" ? running : ""),
        })

        yield* connected.stopped.pipe(
          Effect.catch((error) => Queue.fail(outbox, new AgentRunError({ message: error.reason }))),
          Effect.forkIn(own),
        )
        while (true) yield* runTurn(connected, session, yield* Queue.take(inbox))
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
          if (profile.steerPrompt === true) {
            if (
              turn === undefined ||
              !turn.prompted ||
              connection === undefined ||
              sessionId === undefined
            ) {
              return "rejected" as const
            }
            const connected = connection
            const activeSession = sessionId
            const links = yield* acpFileLinks(options.cwd, message.mentions ?? [])
            const prompt = acpPrompt(message, {
              images: connected.agent.agentCapabilities?.promptCapabilities?.image === true,
              embeddedContext:
                connected.agent.agentCapabilities?.promptCapabilities?.embeddedContext === true,
              links,
            })
            yield* connected.request("session/prompt", { sessionId: activeSession, prompt }).pipe(
              Effect.catch(
                () =>
                  options.onNotice?.(
                    "The agent could not confirm your follow-up. Check the reply before sending it again.",
                  ) ?? Effect.void,
              ),
              Effect.forkIn(own),
            )
            return "submitted" as const
          }
          if (turn === undefined) return "rejected" as const
          return yield* steerWith(message.text).pipe(
            Effect.as("providerQueued" as const),
            Effect.orElseSucceed(() => "rejected" as const),
          )
        })

      return {
        messages: Stream.fromQueue(outbox),
        send: (message: AgentUserMessage) => Queue.offer(inbox, message).pipe(Effect.asVoid),
        ...(profile.steer === undefined && profile.steerPrompt !== true
          ? {}
          : {
              steering: profile.steerPrompt ? ("concurrent" as const) : ("native" as const),
              steer: steerTurn,
            }),
        interrupt: interruptTurn,
        setModel: (next: string | undefined) =>
          Effect.gen(function* () {
            if (next === undefined && modelOverridden && defaultModel === undefined) {
              return yield* new AgentRunError({
                message: `${product} needs a fresh session to return to its default model.`,
              })
            }
            const previous = model
            model = next
            if (next !== undefined) modelOverridden = true
            if (connection === undefined || sessionId === undefined || turn !== undefined) return
            yield* chooseModel(connection, sessionId).pipe(
              Effect.tapError(() =>
                Effect.sync(() => {
                  model = previous
                }),
              ),
              Effect.mapError((error) => new AgentRunError({ message: error.reason })),
            )
          }),
        setEffort: (next: ReasoningEffort | undefined) =>
          Effect.gen(function* () {
            if (next === undefined && effortOverridden && defaultEffort === undefined) {
              return yield* new AgentRunError({
                message: `${product} needs a fresh session to return to its default reasoning effort.`,
              })
            }
            const previous = effort
            effort = next
            if (next !== undefined) effortOverridden = true
            if (connection === undefined || sessionId === undefined || turn !== undefined) return
            yield* chooseEffort(connection, sessionId, false).pipe(
              Effect.tapError(() =>
                Effect.sync(() => {
                  effort = previous
                }),
              ),
              Effect.mapError((error) => new AgentRunError({ message: error.reason })),
            )
          }),
        contextUsage: Effect.sync(() => context),
        planUsage:
          profile.planUsage === undefined ? Effect.succeed(undefined) : profile.planUsage(),
      } satisfies AgentRun
    })
