import {
  HUMANITY_MCP_SERVER,
  isSetupToolName,
  parseMcpToolName,
  SETUP_ASKS,
  SETUP_TOOL_NAMES,
} from "./Policy.ts"
import type { Autonomy, SetupToolName } from "./Policy.ts"
import { REPEAT_WORDS, type ScheduleRepeat } from "./Schedule.ts"
import { colorThemeName } from "./Theme.ts"

export const MAX_SECRET_LENGTH = 20_000

export const SETTINGS_PARTS = {
  composer: "Chat",
  threads: "Threads",
  editor: "Editor",
  terminal: "Terminal",
  browser: "Browser",
  writing: "Commits and pull requests",
  workflow: "Workflow",
} as const
export type SettingsPart = keyof typeof SETTINGS_PARTS

export const SETTINGS_PART_NAMES = [
  "composer",
  "threads",
  "editor",
  "terminal",
  "browser",
  "writing",
  "workflow",
] as const satisfies ReadonlyArray<SettingsPart>

export interface SetupCall {
  readonly tool: SetupToolName
  readonly asks: string
  readonly doing: string
  readonly done: string
  readonly about: string | undefined
  readonly rows: ReadonlyArray<{ readonly label: string; readonly value: string }>
  /** `later` runs later on its own, so it asks in every mode but Auto. `always` asks in Auto too. */
  readonly guard: "later" | "always" | undefined
  readonly onlyHuman: boolean
  /** Why it asks, when the usual reason does not say it. */
  readonly why: string | undefined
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
  return SETUP_TOOL_NAMES.find((tool) => SETUP_ASKS[tool] === toolName)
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

/** What undoes a choice of the human's, or cannot be undone. */
const SERVER_ASKS: Readonly<Record<string, Pick<SetupCall, "guard" | "why">>> = {
  enable: { guard: "always", why: "It was turned off." },
  remove: { guard: "always", why: "It is gone for good." },
}

type Told = Omit<SetupCall, "tool" | "guard" | "onlyHuman" | "why"> &
  Partial<Pick<SetupCall, "guard" | "onlyHuman" | "why">>

const reading = (what: string): Told => ({
  asks: `Read ${what}`,
  doing: `Reading ${what}`,
  done: `Read ${what}`,
  about: undefined,
  rows: [],
})

const projectCall = (fields: Fields): Told => {
  const changed = PROJECT_LABELS.filter(([field]) => fields[field] !== undefined)
  if (changed.length === 0) return reading("the project's settings")
  return {
    asks: "Change the project's settings",
    doing: "Changing the project's settings",
    done: "Changed the project's settings",
    about: changed.map(([, label]) => label).join(", "),
    rows: changed.map(([field, label]) => ({ label, value: shown(fields[field]) })),
    guard: RUN_LATER.some((field) => fields[field] !== undefined) ? "later" : undefined,
  }
}

const startCall = (fields: Fields): Told => {
  const preset = text(fields["preset"])
  const thread = text(fields["thread"])
  const names = text(fields["name"])
  const what = names?.includes(", ") === true ? "MCP servers" : "an MCP server"
  return {
    asks: `Start ${what} in a new thread`,
    doing: `Starting ${what} in a new thread`,
    done: `Started ${what} in a new thread`,
    about: names,
    rows: [
      { label: "Name", value: names ?? "None" },
      ...(preset === undefined ? [] : [{ label: "Preset", value: preset }]),
      ...(thread === undefined ? [] : [{ label: "Thread", value: thread }]),
    ],
    guard: "always",
    why: "You turned it off for other threads.",
  }
}

const serverCall = (fields: Fields): Told => {
  if (fields["action"] === "start") return startCall(fields)
  const [asks, doing, done] = SERVER_WORDS[text(fields["action"]) ?? ""] ?? [
    "Change",
    "Changing",
    "Changed",
  ]
  const args = Array.isArray(fields["args"]) ? fields["args"].map(String) : []
  const command = text(fields["command"])
  const url = text(fields["url"])
  return {
    asks: `${asks} an MCP server`,
    doing: `${doing} an MCP server`,
    done: `${done} an MCP server`,
    about: text(fields["name"]),
    rows: [
      { label: "Name", value: text(fields["name"]) ?? "None" },
      ...(command === undefined ? [] : [{ label: "Command", value: [command, ...args].join(" ") }]),
      ...(url === undefined ? [] : [{ label: "Address", value: url }]),
    ],
    ...(SERVER_ASKS[text(fields["action"]) ?? ""] ?? { guard: "later" }),
  }
}

const listOf = (value: unknown): ReadonlyArray<unknown> => (Array.isArray(value) ? value : [])

const nameOf = (entry: unknown): string =>
  typeof entry === "string" ? entry : (text(fieldsOf(entry)["name"]) ?? "")

const skillLine = (entry: unknown): string =>
  `${nameOf(entry)} (${fieldsOf(entry)["use"] === "first" ? "read first" : "optional"})`

/** The list as it will be, and what it loses. */
const listRow = (
  label: string,
  after: unknown,
  before: unknown,
  line: (entry: unknown) => string,
): ReadonlyArray<{ readonly label: string; readonly value: string }> => {
  if (after === undefined) return []
  const kept = listOf(after).map(nameOf)
  const gone = listOf(before)
    .map(nameOf)
    .filter((name) => !kept.includes(name))
  return [
    { label, value: listOf(after).map(line).join("\n") || "None" },
    ...(gone.length === 0 ? [] : [{ label: `${label} removed`, value: gone.join("\n") }]),
  ]
}

/** Starting a server the human turned off is theirs to allow. */
const startsGuard = (fields: Fields): Pick<SetupCall, "guard"> & { readonly why?: string } =>
  listOf(fields["starts"]).length === 0
    ? { guard: "later" }
    : { guard: "always", why: "It starts an MCP server that is off." }

const PRESET_WORDS: Readonly<Record<string, readonly [string, string, string]>> = {
  create: ["Create a preset", "Creating a preset", "Created a preset"],
  update: ["Change a preset", "Changing a preset", "Changed a preset"],
  delete: ["Delete a preset", "Deleting a preset", "Deleted a preset"],
}

const presetCall = (fields: Fields): Told => {
  const action = text(fields["action"]) ?? ""
  if (action === "list") return reading("the presets")
  const [asks, doing, done] = PRESET_WORDS[action] ?? PRESET_WORDS["update"]!
  const name = text(fields["name"])
  const was = fieldsOf(fields["was"])
  const renamed = text(fields["new_name"])
  const said = fields["about"] ?? fields["description"]
  return {
    asks,
    doing,
    done,
    about: name,
    rows: [
      { label: "Name", value: name ?? "None" },
      ...(renamed === undefined ? [] : [{ label: "New name", value: renamed }]),
      ...(said === undefined ? [] : [{ label: "Description", value: shown(said) }]),
      ...listRow("Skills", fields["skills"], was["skills"], skillLine),
      ...listRow("MCP servers", fields["mcp_servers"], was["mcp_servers"], nameOf),
      ...(fields["instructions"] === undefined
        ? []
        : [{ label: "Instructions", value: shown(fields["instructions"]) }]),
      ...listRow("MCP servers started", fields["starts"], undefined, nameOf),
    ],
    ...(action === "delete"
      ? { guard: "always", why: "It is gone for good." }
      : { why: "New threads follow it without asking you.", ...startsGuard(fields) }),
  }
}

const settingLabel = (key: string): string => {
  const words = key.replaceAll(/([A-Z])/g, " $1").toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const settingsCall = (fields: Fields): Told => {
  const changed = Object.entries(fieldsOf(fields["settings"]))
  if (changed.length === 0) return reading("Humanity's settings")
  const part = text(fields["part"])
  const name = SETTINGS_PART_NAMES.find((each) => each === part)
  return {
    asks: "Change Humanity's settings",
    doing: "Changing Humanity's settings",
    done: "Changed Humanity's settings",
    about: `${name === undefined ? "" : `${SETTINGS_PARTS[name]}: `}${changed.map(([key]) => settingLabel(key).toLowerCase()).join(", ")}`,
    rows: changed.map(([key, value]) => ({
      label: settingLabel(key),
      value: typeof value === "number" ? String(value) : value === null ? "Default" : shown(value),
    })),
  }
}

const SCHEMES: Readonly<Record<string, string>> = {
  light: "Light",
  dark: "Dark",
  system: "As the system",
}

const themeCall = (fields: Fields): Told => {
  const scheme = text(fields["scheme"])
  const theme = text(fields["theme"])
  const rows = [
    ...(scheme === undefined ? [] : [{ label: "Color scheme", value: SCHEMES[scheme] ?? scheme }]),
    ...(theme === undefined ? [] : [{ label: "Theme", value: colorThemeName(theme) }]),
  ]
  return {
    asks: "Change the theme",
    doing: "Changing the theme",
    done: "Changed the theme",
    about: rows.length === 0 ? undefined : rows.map((row) => row.value).join(", "),
    rows,
  }
}

export const describeWhen = (at: string, repeat: ScheduleRepeat | null): string => {
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return at
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
  const day = date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
  if (repeat === null) return `${day}, ${time}`
  return repeat === "hour"
    ? `${REPEAT_WORDS.hour}, from ${day}, ${time}`
    : `${REPEAT_WORDS[repeat]} at ${time}, from ${day}`
}

const isRepeat = (value: string | undefined): value is ScheduleRepeat =>
  value !== undefined && Object.hasOwn(REPEAT_WORDS, value)

const scheduleCall = (fields: Fields): Told => {
  const action = text(fields["action"])
  if (action === "list") return reading("the scheduled threads")
  const prompt = text(fields["prompt"])
  const title = text(fields["title"]) ?? prompt?.split("\n")[0]
  if (action === "cancel") {
    return {
      asks: "Cancel a scheduled thread",
      doing: "Canceling a scheduled thread",
      done: "Canceled a scheduled thread",
      about: title,
      rows: title === undefined ? [] : [{ label: "Thread", value: title }],
    }
  }
  const at = text(fields["at"])
  const repeat = text(fields["repeat"])
  const model = text(fields["model"])
  const preset = text(fields["preset"])
  return {
    asks: "Schedule a thread",
    doing: "Scheduling a thread",
    done: "Scheduled a thread",
    about: title,
    rows: [
      ...(at === undefined
        ? []
        : [{ label: "When", value: describeWhen(at, isRepeat(repeat) ? repeat : null) }]),
      ...(prompt === undefined ? [] : [{ label: "Message", value: prompt }]),
      ...(model === undefined ? [] : [{ label: "Model", value: model }]),
      ...(preset === undefined ? [] : [{ label: "Preset", value: preset }]),
      ...listRow("MCP servers started", fields["starts"], undefined, nameOf),
      ...(fields["worktree"] === true ? [{ label: "Worktree", value: "Its own" }] : []),
    ],
    ...startsGuard(fields),
  }
}

const worktreeCall = (fields: Fields): Told => {
  const next = text(fields["next"])
  const branch = text(fields["branch"])
  const baseRef = text(fields["base_ref"])
  return {
    asks: "Move this thread to a worktree",
    doing: "Moving to a worktree",
    done: "Asked to move to a worktree",
    about: branch,
    rows: [
      ...(branch === undefined ? [] : [{ label: "Branch", value: branch }]),
      ...(baseRef === undefined ? [] : [{ label: "Base", value: baseRef }]),
      ...(next === undefined ? [] : [{ label: "Then", value: next }]),
    ],
  }
}

const secretCall = (fields: Fields): Told => {
  const label = text(fields["label"])
  const reason = text(fields["reason"])
  const url = text(fields["url"])
  return {
    asks: "Asks for a secret",
    doing: "Asking for a secret",
    done: "Asked for a secret",
    about: label,
    rows: [
      ...(reason === undefined ? [] : [{ label: "Why", value: reason }]),
      ...(url === undefined ? [] : [{ label: "Where to get it", value: url }]),
    ],
    onlyHuman: true,
  }
}

const CALLS: Readonly<Record<SetupToolName, (fields: Fields) => Told>> = {
  project_update: projectCall,
  mcp_server_update: serverCall,
  preset_update: presetCall,
  settings_update: settingsCall,
  theme_set: themeCall,
  schedule_task: scheduleCall,
  worktree_handoff: worktreeCall,
  request_secret: secretCall,
}

export const setupCall = (toolName: string, input: unknown): SetupCall | undefined => {
  const tool = setupToolOf(toolName)
  if (tool === undefined) return undefined
  return {
    guard: undefined,
    onlyHuman: false,
    why: undefined,
    ...CALLS[tool](fieldsOf(input)),
    tool,
  }
}

/** The commands a call sets up to run later, so a project's rules and sensitive files hold for them. */
export const laterCommands = (toolName: string, input: unknown): ReadonlyArray<string> => {
  const tool = setupToolOf(toolName)
  const fields = fieldsOf(input)
  if (tool === "mcp_server_update" && fields["action"] === "add") {
    return [
      [fields["command"], ...listOf(fields["args"])].map((word) => text(word) ?? "").join(" "),
    ]
      .map((line) => line.trim())
      .filter((line) => line !== "")
  }
  if (tool !== "project_update") return []
  return [
    fields["setup_script"],
    fields["teardown_script"],
    ...listOf(fields["checks"]).map((check) => fieldsOf(check)["command"]),
  ].flatMap((command) => text(command) ?? [])
}

/** What asks whatever the human allowed before in the thread. */
export const asksAnyway = (autonomy: Autonomy, toolName: string, input: unknown): boolean => {
  const call = setupCall(toolName, input)
  return (
    call?.onlyHuman === true ||
    call?.guard === "always" ||
    (call?.guard === "later" && autonomy !== "auto")
  )
}
