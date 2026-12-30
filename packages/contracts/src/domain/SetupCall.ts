import { HUMANITY_MCP_SERVER, isSetupToolName, parseMcpToolName, SETUP_ASKS } from "./Policy.ts"
import type { SetupToolName } from "./Policy.ts"

export interface SetupCall {
  readonly tool: SetupToolName
  readonly asks: string
  readonly doing: string
  readonly done: string
  readonly about: string | undefined
  readonly rows: ReadonlyArray<{ readonly label: string; readonly value: string }>
  readonly runsLater: boolean
}

type Fields = Readonly<Record<string, unknown>>

const fieldsOf = (input: unknown): Fields =>
  typeof input === "object" && input !== null ? (input as Fields) : {}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined

const setupToolOf = (toolName: string): SetupToolName | undefined => {
  const parsed = parseMcpToolName(toolName)
  if (parsed !== undefined) {
    return parsed.server === HUMANITY_MCP_SERVER && isSetupToolName(parsed.tool)
      ? parsed.tool
      : undefined
  }
  if (toolName === SETUP_ASKS.project_update) return "project_update"
  return toolName === SETUP_ASKS.mcp_server_update ? "mcp_server_update" : undefined
}

const PROJECT_LABELS: ReadonlyArray<readonly [field: string, label: string]> = [
  ["name", "Name"],
  ["setup_script", "Setup script"],
  ["teardown_script", "Teardown script"],
  ["checks", "Checks"],
  ["branch_prefix", "Branch prefix"],
  ["merge_method", "Merge method"],
  ["draft_pull_requests", "Draft pull requests"],
  ["worktree_for_new_threads", "Worktree for new threads"],
]

const RUN_LATER: ReadonlyArray<string> = ["setup_script", "teardown_script", "checks"]

const shown = (value: unknown): string => {
  if (typeof value === "boolean") return value ? "On" : "Off"
  if (Array.isArray(value)) {
    return value.length === 0
      ? "None"
      : value
          .map((each) => {
            const fields = fieldsOf(each)
            const after = fields["after_each_turn"] === true ? " (after each turn)" : ""
            return `${String(fields["name"])}: ${String(fields["command"])}${after}`
          })
          .join("\n")
  }
  return text(value) ?? "None"
}

const SERVER_WORDS: Readonly<Record<string, readonly [string, string, string]>> = {
  add: ["Add", "Adding", "Added"],
  enable: ["Turn on", "Turning on", "Turned on"],
  disable: ["Turn off", "Turning off", "Turned off"],
  remove: ["Remove", "Removing", "Removed"],
}

export const setupCall = (toolName: string, input: unknown): SetupCall | undefined => {
  const tool = setupToolOf(toolName)
  if (tool === undefined) return undefined
  const fields = fieldsOf(input)
  if (tool === "project_update") {
    const changed = PROJECT_LABELS.filter(([field]) => fields[field] !== undefined)
    return {
      tool,
      asks: "Change the project's settings",
      doing: "Changing the project's settings",
      done: "Changed the project's settings",
      about: changed.length === 0 ? undefined : changed.map(([, label]) => label).join(", "),
      rows: changed.map(([field, label]) => ({ label, value: shown(fields[field]) })),
      runsLater: RUN_LATER.some((field) => fields[field] !== undefined),
    }
  }
  const [asks, doing, done] = SERVER_WORDS[text(fields["action"]) ?? ""] ?? [
    "Change",
    "Changing",
    "Changed",
  ]
  const args = Array.isArray(fields["args"]) ? fields["args"].map(String) : []
  const command = text(fields["command"])
  const url = text(fields["url"])
  return {
    tool,
    asks: `${asks} an MCP server`,
    doing: `${doing} an MCP server`,
    done: `${done} an MCP server`,
    about: text(fields["name"]),
    rows: [
      { label: "Name", value: text(fields["name"]) ?? "None" },
      ...(command === undefined ? [] : [{ label: "Command", value: [command, ...args].join(" ") }]),
      ...(url === undefined ? [] : [{ label: "Address", value: url }]),
    ],
    runsLater: true,
  }
}

export const alwaysAsks = (toolName: string, input: unknown): boolean =>
  setupCall(toolName, input)?.runsLater === true
