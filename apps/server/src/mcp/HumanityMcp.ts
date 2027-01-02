import {
  AgentProvider,
  type AppToolName,
  formatOpenedThread,
  HUMANITY_MCP_SERVER,
  type CheckToolName,
  type ForgeToolName,
  isAppToolName,
  isSetupToolName,
  type SetupToolName,
  isCheckToolName,
  isThreadControlToolName,
  type ThreadControlToolName,
  isForgeToolName,
  isPreviewToolName,
  isReviewToolName,
  isTerminalToolName,
  isVisualToolName,
  OPEN_THREAD_TOOL_NAME,
  ORCHESTRATOR_CAPABILITIES_TOOL_NAME,
  type OpenedThread,
  PLAN_TOOL_NAME,
  PROVIDER_NAMES,
  type PreviewToolName,
  ReasoningEffort,
  type ReviewToolName,
  SKILL_TOOL_NAME,
  type TerminalToolName,
  THREAD_HISTORY_TOOL_NAME,
  THREAD_RESULT_TOOL_NAME,
  ThreadInteractionMode,
  ThreadRole,
  TOOL_CALL_NAME,
  TOOL_SEARCH_NAME,
  toolArguments,
  type VisualToolName,
} from "@humanity/contracts"
import type { McpUpstream } from "./McpSignIn.ts"
import { Context, Data, Effect, Layer, Option, Schema, type Scope } from "effect"
import { randomBytes } from "node:crypto"
import type { RemoteMcpServer } from "../agent/AgentRunner.ts"
import { THREAD_HISTORY_TOOL_DEFINITION } from "../agent/handoff.ts"
import { THREAD_RESULT_TOOL_DEFINITION } from "../agent/threadResult.ts"
import type { ServedSkill } from "../extensions/skillCatalog.ts"
import { PREVIEW_TOOL_DEFINITIONS, type PreviewReply } from "../preview/agentTools.ts"
import { CHECK_TOOL_DEFINITIONS } from "../checks/agentTools.ts"
import { THREAD_CONTROL_TOOL_DEFINITIONS } from "../agent/threadTools.ts"
import { APP_TOOL_DEFINITIONS } from "../agent/appTools.ts"
import { SETUP_TOOL_DEFINITIONS } from "../agent/setupTools.ts"
import { PLAN_TOOL_DEFINITION } from "../agent/planTool.ts"
import { REVIEW_TOOL_DEFINITIONS } from "../agent/reviewTools.ts"
import { VISUAL_TOOL_DEFINITIONS } from "../agent/visualTools.ts"
import { FORGE_TOOL_DEFINITIONS } from "../forge/agentTools.ts"
import { skillToolDefinition } from "../extensions/skillTool.ts"
import { ServerConfig } from "../ServerConfig.ts"
import {
  HUMANITY_INSTRUCTIONS,
  TERMINAL_TOOL_DEFINITIONS,
  type ToolText,
} from "../terminal/agentTools.ts"
import { isRecord } from "../unknown.ts"
import { APP_VERSION } from "../version.ts"
import {
  isOutsideToolName,
  OUTSIDE_INSTRUCTIONS,
  OUTSIDE_TOOL_DEFINITIONS,
  type OutsideToolName,
} from "./outsideTools.ts"
import { type SearchableTool, searchTools } from "./toolSearch.ts"

export const MCP_PATH = "/mcp"

export const HUMANITY_TOOL_TIMEOUT_MS = 86_400_000

const PROTOCOL_VERSIONS: ReadonlyArray<string> = [
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
]

export const OpenThreadRequest = Schema.Struct({
  prompt: Schema.String,
  title: Schema.optional(Schema.NullOr(Schema.String)),
  provider: Schema.optional(Schema.NullOr(AgentProvider)),
  model: Schema.optional(Schema.NullOr(Schema.String)),
  effort: Schema.optional(Schema.NullOr(ReasoningEffort)),
  worktree: Schema.optional(Schema.NullOr(Schema.Boolean)),
  role: Schema.optional(Schema.NullOr(ThreadRole)),
  base_ref: Schema.optional(Schema.NullOr(Schema.String)),
  start_from_origin: Schema.optional(Schema.NullOr(Schema.Boolean)),
  interaction_mode: Schema.optional(Schema.NullOr(ThreadInteractionMode)),
  client_request_id: Schema.optional(Schema.NullOr(Schema.String)),
  notify_on_complete: Schema.optional(Schema.NullOr(Schema.Boolean)),
  after: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
  preset: Schema.optional(Schema.NullOr(Schema.String)),
  human_asked: Schema.optional(Schema.NullOr(Schema.Boolean)),
})
export type OpenThreadRequest = typeof OpenThreadRequest.Type
const decodeOpenThread = Schema.decodeUnknownOption(OpenThreadRequest)

export class OpenThreadFailed extends Data.TaggedError("OpenThreadFailed")<{
  readonly reason: string
}> {}

export interface HumanityTools {
  /** For an app outside Humanity. It gets these tools and no others. */
  readonly outside?: (tool: OutsideToolName, args: unknown) => Effect.Effect<ToolText>
  readonly deferSecondaryTools?: boolean
  /** The servers this agent reaches through Humanity, which is signed in to them. */
  readonly upstreams?: ReadonlyMap<string, McpUpstream>
  readonly capabilities?: () => Effect.Effect<ToolText>
  /** The agent may open threads for parts of its own work, without being asked to. */
  readonly splitsWork?: boolean
  readonly openThread?: (
    request: OpenThreadRequest,
    toolUseId?: string | undefined,
  ) => Effect.Effect<OpenedThread, OpenThreadFailed>
  readonly terminal?: (
    tool: TerminalToolName,
    args: unknown,
    toolUseId?: string | undefined,
  ) => Effect.Effect<ToolText>
  readonly skills?: {
    readonly catalog: ReadonlyArray<ServedSkill>
    readonly refresh?: Effect.Effect<ReadonlyArray<ServedSkill>>
    readonly load: (args: unknown) => Effect.Effect<ToolText>
  }
  readonly history?: (args: unknown) => Effect.Effect<ToolText>
  readonly threadResult?: (args: unknown) => Effect.Effect<ToolText>
  readonly threads?: (tool: ThreadControlToolName, args: unknown) => Effect.Effect<ToolText>
  readonly setup?: (
    tool: SetupToolName,
    args: unknown,
    toolUseId?: string | undefined,
  ) => Effect.Effect<ToolText>
  readonly app?: {
    readonly offered: ReadonlyArray<AppToolName>
    readonly call: (tool: AppToolName, args: unknown) => Effect.Effect<ToolText>
  }
  readonly preview?: (
    tool: PreviewToolName,
    args: unknown,
    toolUseId?: string | undefined,
  ) => Effect.Effect<PreviewReply>
  readonly checks?: (
    tool: CheckToolName,
    args: unknown,
    toolUseId?: string | undefined,
  ) => Effect.Effect<ToolText>
  readonly forge?: (
    tool: ForgeToolName,
    args: unknown,
    toolUseId?: string | undefined,
  ) => Effect.Effect<ToolText>
  readonly visuals?: (tool: VisualToolName, args: unknown) => Effect.Effect<ToolText>
  readonly review?: (tool: ReviewToolName, args: unknown) => Effect.Effect<ToolText>
  readonly plan?: (args: unknown, toolUseId?: string | undefined) => Effect.Effect<ToolText>
}

const providers = AgentProvider.literals
  .map((provider) => `\`${provider}\` (${PROVIDER_NAMES[provider]})`)
  .join(", ")

const ONLY_WHEN_ASKED =
  "Use it only when the human asks you to open, start or hand work to another thread, optionally on a specific provider, model or reasoning effort; never on your own initiative."

/** More of an agent's own helpers at once would mostly wait on each other and on the plan's limit. */
export const HELPERS_LIMIT = 4

const SPLIT_WORK = `Use it when the human asks you to open, start or hand work to another thread, optionally on a specific provider, model or reasoning effort. In Auto mode you may also split your own work, with \`human_asked: false\`: only when it has large parts that do not depend on each other and would each take many steps, at most ${HELPERS_LIMIT} at once. Do small, quick or sequential work yourself; each thread uses more of the human's plan. Each part that changes files gets a worktree: tell it to commit its work to its branch before it ends, keep working on your own part, and when it reports back merge its branch into this thread's, resolve conflicts and check the whole.`

const openThreadDescription = (splitsWork: boolean) =>
  `Opens a new thread in Humanity, in the same project as this one, and starts it on the given prompt. ${splitsWork ? SPLIT_WORK : ONLY_WHEN_ASKED}
The new thread is a separate conversation with its own agent: it sees nothing of this one, so the prompt must stand on its own (the problem, the files involved, what done looks like). It starts in the project's checkout, which this thread may also be working in; pass \`worktree: true\` to start it in a worktree and branch of its own, from the commit this thread's folder is on (uncommitted changes stay behind), so the two never edit the same files. To wait for it to finish and read its reply, call thread_result with the id the result gives; thread_list, thread_diff, thread_send and thread_cancel follow and steer the threads you opened.
The result gives you a markdown link to the new thread. Use it inline in your reply, where you mention the thread: the human sees it as the project's icon and the thread's title, and clicks it to go there.`

export const OPEN_THREAD_TOOL_DEFINITION = {
  name: OPEN_THREAD_TOOL_NAME,
  title: "Open a thread",
  description: openThreadDescription(false),
  inputSchema: {
    type: "object",
    properties: {
      prompt: {
        type: "string",
        description: "The new thread's first message: the whole task, self-contained.",
      },
      title: {
        type: "string",
        description: "A short title for the thread. Defaults to the prompt's first line.",
      },
      provider: {
        type: "string",
        enum: [...AgentProvider.literals],
        description: `The agent the thread runs on: ${providers}. \`acp\` stands for the agents the human added: \`model\` names which, and it runs in Auto mode only. Leave out for the one this thread runs on.`,
      },
      model: {
        type: "string",
        description:
          "The model to run on, one the provider offers this account. For Claude Code, prefer its aliases: `opus`, `sonnet`, `haiku`, `fable`. A name with its version (`Haiku 5.5`, `claude-haiku-5-5`) is matched to what the account offers; a model it does not offer is refused with the list of those it does. Leave out for the provider's default.",
      },
      effort: {
        type: "string",
        enum: [...ReasoningEffort.literals],
        description: "How hard the model reasons. Leave out for the model's default.",
      },
      worktree: {
        type: "boolean",
        description:
          "Start the thread in a git worktree and branch of its own instead of the project's checkout.",
      },
      role: {
        type: "string",
        enum: [...ThreadRole.literals],
        description:
          "Optional role for the child agent: implementation, research, review, test or general.",
      },
      base_ref: {
        type: "string",
        description: "Git ref to branch the worktree from (only with worktree: true).",
      },
      start_from_origin: {
        type: "boolean",
        description: "Fetch origin first when starting a worktree.",
      },
      interaction_mode: {
        type: "string",
        enum: [...ThreadInteractionMode.literals],
        description: "`plan` starts the child in Plan first mode.",
      },
      client_request_id: {
        type: "string",
        description: "Idempotency key so retries do not open duplicate threads.",
      },
      notify_on_complete: {
        type: "boolean",
        description: "Wake this thread automatically when the child stops (default true).",
      },
      after: {
        type: "array",
        items: { type: "string" },
        description:
          "Ids of threads you opened that must finish first. The new thread then starts by itself and gets their replies as context. After one thread that has a worktree it continues in that worktree, unless `worktree` is true.",
      },
      preset: {
        type: "string",
        description:
          "The human's preset for this kind of work, by a name orchestrator_capabilities lists. Leave out for the project's default.",
      },
    },
    required: ["prompt"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  _meta: { "anthropic/alwaysLoad": true },
}

export const SPLIT_WORK_TOOL_DEFINITION = {
  ...OPEN_THREAD_TOOL_DEFINITION,
  description: openThreadDescription(true),
  inputSchema: {
    ...OPEN_THREAD_TOOL_DEFINITION.inputSchema,
    properties: {
      ...OPEN_THREAD_TOOL_DEFINITION.inputSchema.properties,
      human_asked: {
        type: "boolean",
        description: "Whether the human asked for this thread, or you split your own work.",
      },
    },
    required: ["prompt", "human_asked"],
  },
}

export const ORCHESTRATOR_CAPABILITIES_TOOL_DEFINITION = {
  name: ORCHESTRATOR_CAPABILITIES_TOOL_NAME,
  title: "List available providers, models and presets",
  description:
    "Lists signed-in providers, available models, reasoning efforts, the human's presets, and this thread's permission mode before delegating with open_thread.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false },
  _meta: { "anthropic/alwaysLoad": true },
}

export const TOOL_SEARCH_TOOL_DEFINITION = {
  name: TOOL_SEARCH_NAME,
  title: "Search deferred Humanity tools",
  description:
    "Finds Humanity tools not listed up front (forge PR/issues, preview browser, setup/presets/schedules/secrets, visuals, review comments, thread search). Pass a query such as `pr`, `preview`, `preset`, `schedule`, `secret`, `chart`, or `search`, then call them via tool_call.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Keywords or exact tool name to find." },
    },
    required: ["query"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  _meta: { "anthropic/alwaysLoad": true },
}

export const TOOL_CALL_TOOL_DEFINITION = {
  name: TOOL_CALL_NAME,
  title: "Call a Humanity tool by name",
  description:
    "Invokes a Humanity tool found with tool_search by its exact name and arguments object.",
  inputSchema: {
    type: "object",
    properties: {
      name: { type: "string", description: "Exact Humanity tool name." },
      arguments: { type: "object", description: "Arguments matching that tool's inputSchema." },
    },
    required: ["name"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  _meta: { "anthropic/alwaysLoad": true },
}

const withAntigravityAlwaysLoad = (tool: unknown): unknown => {
  if (!isRecord(tool)) return tool
  const meta = isRecord(tool["_meta"]) ? tool["_meta"] : undefined
  if (meta === undefined || meta["anthropic/alwaysLoad"] !== true) return tool
  return { ...tool, _meta: { ...meta, "antigravity/alwaysLoad": true } }
}

const secondaryTools = (tools: HumanityTools): ReadonlyArray<SearchableTool> => [
  ...(tools.app?.offered ?? []).map((name) => APP_TOOL_DEFINITIONS[name]),
  ...(tools.setup === undefined ? [] : SETUP_TOOL_DEFINITIONS),
  ...(tools.preview === undefined ? [] : PREVIEW_TOOL_DEFINITIONS),
  ...(tools.forge === undefined ? [] : FORGE_TOOL_DEFINITIONS),
  ...(tools.visuals === undefined ? [] : VISUAL_TOOL_DEFINITIONS),
  ...(tools.review === undefined ? [] : REVIEW_TOOL_DEFINITIONS),
]

const listTools = (
  tools: HumanityTools,
  catalog: ReadonlyArray<ServedSkill> = tools.skills?.catalog ?? [],
): ReadonlyArray<unknown> => {
  if (tools.outside !== undefined) return OUTSIDE_TOOL_DEFINITIONS
  const core: Array<unknown> = [
    ...(tools.openThread === undefined
      ? []
      : [tools.splitsWork === true ? SPLIT_WORK_TOOL_DEFINITION : OPEN_THREAD_TOOL_DEFINITION]),
    ...(tools.capabilities === undefined ? [] : [ORCHESTRATOR_CAPABILITIES_TOOL_DEFINITION]),
    ...(tools.threadResult === undefined ? [] : [THREAD_RESULT_TOOL_DEFINITION]),
    ...(tools.threads === undefined ? [] : THREAD_CONTROL_TOOL_DEFINITIONS),
    ...(tools.terminal === undefined ? [] : TERMINAL_TOOL_DEFINITIONS),
    ...(tools.checks === undefined ? [] : CHECK_TOOL_DEFINITIONS),
    ...(tools.plan === undefined ? [] : [PLAN_TOOL_DEFINITION]),
    ...(tools.skills === undefined || catalog.length === 0 ? [] : [skillToolDefinition(catalog)]),
    ...(tools.history === undefined ? [] : [THREAD_HISTORY_TOOL_DEFINITION]),
  ]
  const extra = secondaryTools(tools)
  if (tools.deferSecondaryTools === true && extra.length > 0) {
    return [...core, TOOL_SEARCH_TOOL_DEFINITION, TOOL_CALL_TOOL_DEFINITION].map(
      withAntigravityAlwaysLoad,
    )
  }
  return [...core, ...extra].map(withAntigravityAlwaysLoad)
}

export interface McpReply {
  readonly status: number
  readonly body?: unknown
}

type JsonRpcId = string | number | null

const result = (id: JsonRpcId, value: unknown) => ({ jsonrpc: "2.0", id, result: value })
const error = (id: JsonRpcId, code: number, message: string) => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
})
const toolText = (text: string, isError = false) => ({
  content: [{ type: "text", text }],
  ...(isError ? { isError: true } : {}),
})

const previewContent = (reply: PreviewReply) => ({
  content: [
    ...(reply.image === undefined
      ? []
      : [{ type: "image", data: reply.image.data, mimeType: reply.image.mimeType }]),
    { type: "text", text: reply.text },
  ],
  ...(reply.isError ? { isError: true } : {}),
})

const PARSE_ERROR = -32700
const INVALID_REQUEST = -32600
const METHOD_NOT_FOUND = -32601
const INVALID_PARAMS = -32602

const TOOL_USE_ID_META = ["claudecode/toolUseId", "humanity/toolUseId", "callId"] as const

export const callerToolUseId = (params: Record<string, unknown>): string | undefined => {
  const meta = params["_meta"]
  if (!isRecord(meta)) return undefined
  for (const key of TOOL_USE_ID_META) {
    const value = meta[key]
    if (typeof value === "string" && value.trim() !== "") return value
  }
  return undefined
}

type ToolReply = ReturnType<typeof previewContent>

const searchDeferredTools = (tools: HumanityTools, args: unknown): ToolReply =>
  toolText(
    searchTools(
      secondaryTools(tools),
      isRecord(args) && typeof args["query"] === "string" ? args["query"].trim() : "",
    ),
  )

const callTool = (
  tools: HumanityTools,
  params: Record<string, unknown>,
): Option.Option<Effect.Effect<ToolReply>> => {
  const name = params["name"]
  if (tools.outside !== undefined) {
    return typeof name === "string" && isOutsideToolName(name)
      ? Option.some(
          Effect.map(tools.outside(name, params["arguments"] ?? {}), (said) =>
            toolText(said.text, said.isError),
          ),
        )
      : Option.none()
  }
  const { terminal, openThread, skills, history, threadResult, preview, checks, forge, threads } =
    tools
  if (name === ORCHESTRATOR_CAPABILITIES_TOOL_NAME) {
    if (tools.capabilities === undefined) return Option.none()
    return Option.some(
      Effect.map(tools.capabilities(), (said) => toolText(said.text, said.isError)),
    )
  }
  if (name === TOOL_SEARCH_NAME) {
    if (tools.deferSecondaryTools !== true) return Option.none()
    return Option.some(Effect.succeed(searchDeferredTools(tools, params["arguments"] ?? {})))
  }
  if (name === TOOL_CALL_NAME) {
    if (tools.deferSecondaryTools !== true) return Option.none()
    const inner = params["arguments"]
    if (!isRecord(inner) || typeof inner["name"] !== "string" || inner["name"].trim() === "") {
      return Option.some(
        Effect.succeed(toolText("Pass `name` (exact tool name) and optional `arguments`.", true)),
      )
    }
    const targetName = inner["name"].trim()
    if (targetName === TOOL_CALL_NAME || targetName === TOOL_SEARCH_NAME) {
      return Option.some(
        Effect.succeed(toolText(`Cannot invoke ${targetName} via tool_call.`, true)),
      )
    }
    return Option.orElseSome(
      callTool(tools, {
        name: targetName,
        arguments: toolArguments(inner["arguments"]),
        ...(params["_meta"] === undefined ? {} : { _meta: params["_meta"] }),
      }),
      () =>
        Effect.succeed(
          toolText(
            `There is no Humanity tool named ${targetName}. Find it with tool_search.`,
            true,
          ),
        ),
    )
  }
  if (typeof name === "string" && isVisualToolName(name)) {
    if (tools.visuals === undefined) return Option.none()
    return Option.some(
      Effect.map(tools.visuals(name, params["arguments"] ?? {}), (said) =>
        toolText(said.text, said.isError),
      ),
    )
  }
  if (name === PLAN_TOOL_NAME) {
    if (tools.plan === undefined) return Option.none()
    return Option.some(
      Effect.map(tools.plan(params["arguments"] ?? {}, callerToolUseId(params)), (said) =>
        toolText(said.text, said.isError),
      ),
    )
  }
  if (typeof name === "string" && isReviewToolName(name)) {
    if (tools.review === undefined) return Option.none()
    return Option.some(
      Effect.map(tools.review(name, params["arguments"] ?? {}), (said) =>
        toolText(said.text, said.isError),
      ),
    )
  }
  if (typeof name === "string" && isThreadControlToolName(name)) {
    if (threads === undefined) return Option.none()
    return Option.some(
      Effect.map(threads(name, params["arguments"] ?? {}), (said) =>
        toolText(said.text, said.isError),
      ),
    )
  }
  if (typeof name === "string" && isSetupToolName(name)) {
    if (tools.setup === undefined) return Option.none()
    return Option.some(
      Effect.map(tools.setup(name, params["arguments"] ?? {}, callerToolUseId(params)), (said) =>
        toolText(said.text, said.isError),
      ),
    )
  }
  if (typeof name === "string" && isAppToolName(name)) {
    if (tools.app?.offered.includes(name) !== true) return Option.none()
    return Option.some(
      Effect.map(tools.app.call(name, params["arguments"] ?? {}), (said) =>
        toolText(said.text, said.isError),
      ),
    )
  }
  if (typeof name === "string" && isCheckToolName(name)) {
    if (checks === undefined) return Option.none()
    return Option.some(
      Effect.map(checks(name, params["arguments"] ?? {}, callerToolUseId(params)), (said) =>
        toolText(said.text, said.isError),
      ),
    )
  }
  if (typeof name === "string" && isForgeToolName(name)) {
    if (forge === undefined) return Option.none()
    return Option.some(
      Effect.map(forge(name, params["arguments"] ?? {}, callerToolUseId(params)), (said) =>
        toolText(said.text, said.isError),
      ),
    )
  }
  if (typeof name === "string" && isPreviewToolName(name)) {
    if (preview === undefined) return Option.none()
    return Option.some(
      Effect.map(preview(name, params["arguments"] ?? {}, callerToolUseId(params)), previewContent),
    )
  }
  if (name === THREAD_RESULT_TOOL_NAME) {
    if (threadResult === undefined) return Option.none()
    return Option.some(
      Effect.map(threadResult(params["arguments"] ?? {}), (said) =>
        toolText(said.text, said.isError),
      ),
    )
  }
  if (name === THREAD_HISTORY_TOOL_NAME) {
    if (history === undefined) return Option.none()
    return Option.some(
      Effect.map(history(params["arguments"] ?? {}), (said) => toolText(said.text, said.isError)),
    )
  }
  if (name === SKILL_TOOL_NAME) {
    if (skills === undefined || (skills.catalog.length === 0 && skills.refresh === undefined)) {
      return Option.none()
    }
    return Option.some(
      Effect.map(skills.load(params["arguments"] ?? {}), (said) =>
        toolText(said.text, said.isError),
      ),
    )
  }
  if (typeof name === "string" && isTerminalToolName(name)) {
    if (terminal === undefined) return Option.none()
    return Option.some(
      Effect.map(terminal(name, params["arguments"] ?? {}, callerToolUseId(params)), (said) =>
        toolText(said.text, said.isError),
      ),
    )
  }
  if (name !== OPEN_THREAD_TOOL_NAME || openThread === undefined) return Option.none()
  const request = decodeOpenThread(params["arguments"] ?? {})
  if (Option.isNone(request)) {
    return Option.some(
      Effect.succeed(
        toolText(
          `No thread was opened: the arguments do not match the tool's input schema. Pass \`prompt\` as a string, and \`provider\` (${AgentProvider.literals.join(", ")}) and \`effort\` (${ReasoningEffort.literals.join(", ")}) only with one of their values.`,
          true,
        ),
      ),
    )
  }
  return Option.some(
    openThread(request.value, callerToolUseId(params)).pipe(
      Effect.match({
        onSuccess: (thread) => toolText(formatOpenedThread(thread)),
        onFailure: (failed) => toolText(failed.reason, true),
      }),
    ),
  )
}

const answer = (tools: HumanityTools, message: unknown): Effect.Effect<unknown> => {
  if (!isRecord(message) || message["jsonrpc"] !== "2.0" || typeof message["method"] !== "string") {
    return Effect.succeed(
      isRecord(message) && ("result" in message || "error" in message)
        ? undefined
        : error(null, INVALID_REQUEST, "Not a JSON-RPC 2.0 request."),
    )
  }
  const rawId = message["id"]
  if (rawId === undefined) return Effect.succeed(undefined)
  const id: JsonRpcId = typeof rawId === "string" || typeof rawId === "number" ? rawId : null
  const params = isRecord(message["params"]) ? message["params"] : {}
  switch (message["method"]) {
    case "initialize": {
      const asked = params["protocolVersion"]
      const protocolVersion =
        typeof asked === "string" && PROTOCOL_VERSIONS.includes(asked)
          ? asked
          : PROTOCOL_VERSIONS[0]
      return Effect.succeed(
        result(id, {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: HUMANITY_MCP_SERVER, title: "Humanity", version: APP_VERSION },
          ...(tools.outside !== undefined
            ? { instructions: OUTSIDE_INSTRUCTIONS }
            : tools.terminal === undefined
              ? {}
              : { instructions: HUMANITY_INSTRUCTIONS }),
        }),
      )
    }
    case "ping":
      return Effect.succeed(result(id, {}))
    case "tools/list":
      return Effect.map(
        tools.skills?.refresh ?? Effect.succeed(tools.skills?.catalog ?? []),
        (catalog) => result(id, { tools: listTools(tools, catalog) }),
      )
    case "tools/call":
      return Option.match(callTool(tools, params), {
        onNone: () =>
          Effect.succeed(error(id, INVALID_PARAMS, `Unknown tool: ${String(params["name"])}`)),
        onSome: (called) => Effect.map(called, (value) => result(id, value)),
      })
    default:
      return Effect.succeed(error(id, METHOD_NOT_FOUND, `Method not found: ${message["method"]}`))
  }
}

export const answerMcp = (tools: HumanityTools, body: unknown): Effect.Effect<McpReply> => {
  if (Array.isArray(body)) {
    if (body.length === 0) {
      return Effect.succeed({ status: 400, body: error(null, INVALID_REQUEST, "Empty batch.") })
    }
    return Effect.map(
      Effect.forEach(body, (message) => answer(tools, message)),
      (answers): McpReply => {
        const said = answers.filter((each) => each !== undefined)
        return said.length === 0 ? { status: 202 } : { status: 200, body: said }
      },
    )
  }
  return Effect.map(answer(tools, body), (said): McpReply =>
    said === undefined ? { status: 202 } : { status: 200, body: said },
  )
}

export const MCP_PARSE_ERROR: McpReply = {
  status: 400,
  body: error(null, PARSE_ERROR, "The body is not JSON."),
}

const BEARER = "Bearer "

export class HumanityMcp extends Context.Service<
  HumanityMcp,
  {
    readonly serve: (tools: HumanityTools) => Effect.Effect<RemoteMcpServer, never, Scope.Scope>
    readonly toolsFor: (authorization: string | undefined) => HumanityTools | undefined
  }
>()("humanity/HumanityMcp") {
  static readonly layer = Layer.effect(
    HumanityMcp,
    Effect.gen(function* () {
      const config = yield* ServerConfig
      const url = `http://${config.host}:${config.port}${MCP_PATH}`
      const threads = new Map<string, HumanityTools>()

      const serve = (tools: HumanityTools) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            const token = randomBytes(32).toString("base64url")
            threads.set(token, tools)
            return token
          }),
          (token) => Effect.sync(() => threads.delete(token)),
        ).pipe(
          Effect.map((token): RemoteMcpServer => ({
            type: "http",
            url,
            headers: { Authorization: `${BEARER}${token}` },
            timeoutMs: HUMANITY_TOOL_TIMEOUT_MS,
          })),
        )

      const toolsFor = (authorization: string | undefined) =>
        authorization?.startsWith(BEARER) === true
          ? threads.get(authorization.slice(BEARER.length))
          : undefined

      return HumanityMcp.of({ serve, toolsFor })
    }),
  )
}
