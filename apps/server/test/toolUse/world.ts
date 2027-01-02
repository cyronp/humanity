import {
  APP_TOOL_NAMES,
  ProjectId,
  SessionId,
  TOOL_CALL_NAME,
  TOOL_SEARCH_NAME,
  toolArguments,
} from "@humanity/contracts"
import { Effect } from "effect"
import {
  answerMcp,
  type HumanityTools,
  OPEN_THREAD_TOOL_DEFINITION,
} from "../../src/mcp/HumanityMcp.ts"
import { isRecord } from "../../src/unknown.ts"

/** One thing the agent did. `tool` has no `mcp__humanity__` prefix, and a deferred tool has its own name. */
export interface Call {
  readonly tool: string
  readonly input: unknown
  readonly failed: boolean
}

interface Tool {
  readonly name: string
  readonly inputSchema: unknown
}

/** Checks the part of JSON Schema that Humanity's tools use. */
export const schemaProblem = (
  schema: unknown,
  value: unknown,
  at = "input",
): string | undefined => {
  if (!isRecord(schema)) return undefined
  const { type } = schema
  const allowed = schema["enum"]
  if (Array.isArray(allowed) && !allowed.includes(value)) {
    return `${at} is not one of ${allowed.join(", ")}`
  }
  if (type === "string" && typeof value !== "string") return `${at} is not text`
  if (type === "boolean" && typeof value !== "boolean") return `${at} is not true or false`
  if (type === "number" && typeof value !== "number") return `${at} is not a number`
  if (type === "integer" && !Number.isInteger(value)) return `${at} is not a whole number`
  if (type === "array") {
    if (!Array.isArray(value)) return `${at} is not a list`
    for (const [index, item] of value.entries()) {
      const problem = schemaProblem(schema["items"], item, `${at}[${index}]`)
      if (problem !== undefined) return problem
    }
    return undefined
  }
  if (type !== "object") return undefined
  if (!isRecord(value)) return `${at} is not an object`
  const properties = isRecord(schema["properties"]) ? schema["properties"] : {}
  for (const name of (schema["required"] as ReadonlyArray<string> | undefined) ?? []) {
    if (value[name] === undefined) return `${at}.${name} is missing`
  }
  for (const [name, given] of Object.entries(value)) {
    if (properties[name] === undefined) {
      if (schema["additionalProperties"] === false) return `${at}.${name} does not exist`
      continue
    }
    const problem = schemaProblem(properties[name], given, `${at}.${name}`)
    if (problem !== undefined) return problem
  }
  return undefined
}

const DEFAULT_REPLIES: Readonly<Record<string, string>> = {
  orchestrator_capabilities: "Providers:\n- claude-code: signed in\n- codex: signed in",
  terminal_list: "No terminal is open.",
  preview_list_servers: "http://localhost:5173/ · port 5173 · node (pid 4242)",
  pr_status: "This branch has no pull request.",
}

/**
 * Humanity as an agent sees it, with its real tools, descriptions and search, and nothing behind
 * them: each call is written down and answered from `replies`.
 */
export const makeWorld = (replies: Readonly<Record<string, string>> = {}) => {
  const calls: Array<Call> = []
  const schemas = new Map<string, unknown>()

  const reply = (tool: string, input: unknown) =>
    Effect.sync(() => {
      const problem = schemaProblem(schemas.get(tool), input)
      calls.push({ tool, input, failed: problem !== undefined })
      return {
        text: problem ?? replies[tool] ?? DEFAULT_REPLIES[tool] ?? "Done.",
        isError: problem !== undefined,
      }
    })

  const tools: HumanityTools = {
    splitsWork: true,
    openThread: (request) =>
      Effect.map(reply(OPEN_THREAD_TOOL_DEFINITION.name, request), () => ({
        sessionId: SessionId.make("s2"),
        projectId: ProjectId.make("p1"),
        title: request.title ?? "Untitled",
        provider: request.provider ?? "claude-code",
        model: request.model ?? null,
        effort: request.effort ?? null,
      })),
    capabilities: () => reply("orchestrator_capabilities", {}),
    threadResult: (args) => reply("thread_result", args),
    history: (args) => reply("thread_history", args),
    plan: (args) => reply("propose_plan", args),
    threads: reply,
    terminal: reply,
    checks: reply,
    setup: reply,
    preview: reply,
    forge: reply,
    visuals: reply,
    review: reply,
    app: { offered: APP_TOOL_NAMES, call: reply },
  }
  const deferred: HumanityTools = { ...tools, deferSecondaryTools: true }

  const ask = (method: string, params?: unknown) =>
    Effect.map(
      answerMcp(deferred, { jsonrpc: "2.0", id: 1, method, params }),
      (answered) => (answered.body as { readonly result?: unknown }).result,
    )
  const toolsIn = (result: unknown) => (result as { readonly tools: ReadonlyArray<Tool> }).tools

  const all = toolsIn(
    (
      Effect.runSync(answerMcp(tools, { jsonrpc: "2.0", id: 1, method: "tools/list" })).body as {
        readonly result: unknown
      }
    ).result,
  )
  for (const tool of all) schemas.set(tool.name, tool.inputSchema)

  return {
    /** What to serve at Humanity's address in a real run. */
    tools: deferred,
    calls,
    has: (tool: string) => schemas.has(tool),
    /** A tool of the agent's own, such as `Bash`. */
    note: (tool: string, input: unknown) => {
      calls.push({ tool, input, failed: false })
    },
    /** The tools listed up front. The agent has to search for the others. */
    listed: Effect.map(ask("tools/list"), (result) => toolsIn(result).map((tool) => tool.name)),
    search: (query: string) =>
      Effect.map(ask("tools/call", { name: TOOL_SEARCH_NAME, arguments: { query } }), (result) => {
        const { text } = (result as { readonly content: readonly [{ readonly text: string }] })
          .content[0]
        const found = toolArguments(text)
        return isRecord(found) ? toolsIn(found).map((tool) => tool.name) : []
      }),
    call: (tool: string, input: unknown) => ask("tools/call", { name: tool, arguments: input }),
    callDeferred: (tool: string, input: unknown) =>
      ask("tools/call", { name: TOOL_CALL_NAME, arguments: { name: tool, arguments: input } }),
  }
}
export type World = ReturnType<typeof makeWorld>
