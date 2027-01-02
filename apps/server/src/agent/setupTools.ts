import {
  BranchPrefix,
  CheckSuite,
  AgentProvider,
  COLOR_THEME_IDS,
  ColorScheme,
  DEFAULT_PRESET_ICON,
  findPreset,
  colorThemeName,
  describeWhen,
  isNoProject,
  MAX_PRESET_DESCRIPTION,
  MAX_PRESET_INSTRUCTIONS,
  MAX_PRESET_NAME,
  MAX_SCHEDULED_TASKS,
  MAX_CHECK_SUITES,
  MAX_SETUP_SCRIPT_LENGTH,
  McpServerName,
  mcpServerNameProblem,
  type McpServer,
  type McpTransportInput,
  McpUrl,
  MergeMethod,
  type Preset,
  PRESET_ICONS,
  PresetDraft,
  PresetSkillUse,
  type Project,
  type ProjectSettings,
  ReasoningEffort,
  type ScheduledTask,
  ScheduleRepeat,
  secretsInLine,
  serversStartedBy,
  SETTINGS_PART_NAMES,
  SETUP_ASKS,
  type SetupToolName,
  type Skill,
  type ThemeChange,
} from "@humanity/contracts"
import { Effect, Option, Schema } from "effect"
import { randomUUID } from "node:crypto"
import type { ToolText } from "../terminal/agentTools.ts"
import type { SettingsSource } from "./appSettings.ts"
import type { PermissionDecision, ToolPermissionRequest } from "./AgentRunner.ts"

export const SETUP_TOOL_DEFINITIONS = [
  {
    name: "project_update",
    title: "Change the project's settings",
    description:
      "Changes this project's settings in Humanity when the human asks or the work needs it: its name, the scripts that run when a worktree is made or removed, the checks, the branch prefix and how pull requests are opened and merged. Pass only what should change; `checks` replaces the whole list, and an empty script removes it. Permission rules, sensitive files and trust in the repository are the human's alone. With no field it reads the current settings.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        setup_script: {
          type: "string",
          maxLength: MAX_SETUP_SCRIPT_LENGTH,
          description: "Runs in each new worktree.",
        },
        teardown_script: {
          type: "string",
          maxLength: MAX_SETUP_SCRIPT_LENGTH,
          description: "Runs before a worktree is removed.",
        },
        checks: {
          type: "array",
          maxItems: MAX_CHECK_SUITES,
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              command: { type: "string" },
              after_each_turn: { type: "boolean" },
            },
            required: ["name", "command"],
            additionalProperties: false,
          },
        },
        branch_prefix: { type: "string" },
        merge_method: { type: "string", enum: [...MergeMethod.literals] },
        draft_pull_requests: { type: "boolean" },
        worktree_for_new_threads: { type: "boolean" },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "mcp_server_update",
    title: "Change the MCP servers",
    description:
      "Adds, turns on or off, or removes an MCP server that Humanity gives every agent, when the human asks or the work needs it. Turning on one that is off, and removing one, always wait for the human; the rest does outside Auto mode. A server runs `command` with `args`, or answers at `url`. Never pass a key or token: add the server without it, and the human enters it in Settings, under MCP. The change reaches this thread with its next message.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["add", "enable", "disable", "remove"] },
        name: { type: "string", description: "Letters, digits, - and _." },
        command: { type: "string" },
        args: { type: "array", items: { type: "string" } },
        url: { type: "string" },
      },
      required: ["action", "name"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
  },
  {
    name: "preset_update",
    title: "Change the presets",
    description:
      "Creates, changes or deletes a preset, when the human asks or the work needs it: the skills, MCP servers and instructions a new thread starts with for one kind of work. Deleting one always waits for the human; the rest does outside Auto mode. `list` shows the presets, and the skills and servers one can use. `update` changes only the fields it gets; a list replaces the whole list. Running threads keep the preset they started with. Never put a key or token in it.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "update", "delete"] },
        name: { type: "string", maxLength: MAX_PRESET_NAME },
        new_name: { type: "string", maxLength: MAX_PRESET_NAME },
        icon: { type: "string", enum: [...PRESET_ICONS] },
        description: {
          type: "string",
          maxLength: MAX_PRESET_DESCRIPTION,
          description: "One line: which work it is for.",
        },
        skills: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              use: {
                type: "string",
                enum: [...PresetSkillUse.literals],
                description: "`first`: read before starting. `optional`: only when needed.",
              },
            },
            required: ["name", "use"],
            additionalProperties: false,
          },
        },
        mcp_servers: { type: "array", items: { type: "string" } },
        instructions: {
          type: "string",
          maxLength: MAX_PRESET_INSTRUCTIONS,
          description: "For any agent and model: name skills, not slash commands.",
        },
      },
      required: ["action"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  {
    name: "settings_update",
    title: "Change Humanity's settings",
    description:
      "Changes Humanity's own settings when the human asks, one `part` of them at a time. Call it with only `part` first: it reads the settings there with their values, and `settings` then takes the ones to change. Permissions, accounts, keys and which programs run are the human's alone, in Settings. The theme is theme_set's.",
    inputSchema: {
      type: "object",
      properties: {
        part: { type: "string", enum: [...SETTINGS_PART_NAMES] },
        settings: { type: "object" },
      },
      required: ["part"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "theme_set",
    title: "Change the theme",
    description:
      "Changes how Humanity looks when the human asks: light, dark or as the system, and the color theme.",
    inputSchema: {
      type: "object",
      properties: {
        scheme: { type: "string", enum: [...ColorScheme.literals] },
        theme: { type: "string", enum: [...COLOR_THEME_IDS] },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "schedule_task",
    title: "Schedule a thread",
    description:
      "Opens a new thread in this project at a set time, once or on a repeat, when the human asks or the work needs it. Outside Auto mode the human confirms it first. `create` takes `prompt`, the thread's whole first message, as it sees nothing of this one, and `at`, the computer's local time (`2027-01-05T09:00`). It runs while Humanity is open; one missed runs once when Humanity opens again. `list` shows what this project has, `cancel` takes an `id`.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "list", "cancel"] },
        prompt: { type: "string" },
        title: { type: "string" },
        at: { type: "string" },
        repeat: { type: "string", enum: [...ScheduleRepeat.literals] },
        provider: { type: "string", enum: [...AgentProvider.literals] },
        model: { type: "string" },
        effort: { type: "string", enum: [...ReasoningEffort.literals] },
        worktree: { type: "boolean", description: "Give each thread a worktree of its own." },
        preset: {
          type: "string",
          description: "A preset's name. Leave out for the project's default.",
        },
        bind_to_current_thread: {
          type: "boolean",
          description: "Post each scheduled run into this thread instead of opening a new one.",
        },
        id: { type: "string" },
      },
      required: ["action"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "worktree_handoff",
    title: "Move this thread to a worktree",
    description:
      "Moves this thread from the project's checkout to a git worktree and branch of its own, when the human asks. Carries uncommitted changes along by default (`carry_changes: true`). The move happens when your turn ends, so end it right after; Humanity then sends you `next`, what is left to do.",
    inputSchema: {
      type: "object",
      properties: {
        next: { type: "string" },
        branch: { type: "string", description: "Optional branch name for the new worktree." },
        base_ref: { type: "string", description: "Optional git ref to branch from." },
        start_from_origin: { type: "boolean", description: "Fetch origin before branching." },
        carry_changes: {
          type: "boolean",
          description: "Carry uncommitted edits into the new worktree (default true).",
        },
      },
      required: ["next"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "request_secret",
    title: "Ask for a secret",
    description:
      'Asks the human for one key, token or password in a private field, when a task needs one. Never ask for it in the chat. You get the path of a file that holds it, not the value: read it only inside the command that uses it, such as `--token "$(cat <path>)"`, and never print it. The file is deleted when this thread\'s agent stops.',
    inputSchema: {
      type: "object",
      properties: {
        label: { type: "string", description: "What it is: `npm token`." },
        reason: { type: "string", description: "What you will use it for, in a sentence." },
        url: { type: "string", description: "The page where the human finds or makes it." },
      },
      required: ["label", "reason"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
] as const satisfies ReadonlyArray<{
  readonly name: SetupToolName
  readonly [key: string]: unknown
}>

const ProjectArgs = Schema.Struct({
  name: Schema.optional(Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(100))),
  setup_script: Schema.optional(Schema.String.check(Schema.isMaxLength(MAX_SETUP_SCRIPT_LENGTH))),
  teardown_script: Schema.optional(
    Schema.String.check(Schema.isMaxLength(MAX_SETUP_SCRIPT_LENGTH)),
  ),
  checks: Schema.optional(
    Schema.Array(
      Schema.Struct({
        name: CheckSuite.fields.name,
        command: CheckSuite.fields.command,
        after_each_turn: Schema.optional(Schema.Boolean),
      }),
    ).check(Schema.isMaxLength(MAX_CHECK_SUITES)),
  ),
  branch_prefix: Schema.optional(BranchPrefix),
  merge_method: Schema.optional(MergeMethod),
  draft_pull_requests: Schema.optional(Schema.Boolean),
  worktree_for_new_threads: Schema.optional(Schema.Boolean),
})
type ProjectArgs = typeof ProjectArgs.Type

const NEXT_MESSAGE = "This thread has the change from its next message."

const ServerArgs = Schema.Struct({
  action: Schema.Literals(["add", "enable", "disable", "remove"]),
  name: McpServerName,
  command: Schema.optional(Schema.NonEmptyString),
  args: Schema.optional(Schema.Array(Schema.String)),
  url: Schema.optional(McpUrl),
})

const PresetArgs = Schema.Struct({
  action: Schema.Literals(["list", "create", "update", "delete"]),
  name: Schema.optional(PresetDraft.fields.name),
  new_name: Schema.optional(PresetDraft.fields.name),
  icon: Schema.optional(PresetDraft.fields.icon),
  description: Schema.optional(PresetDraft.fields.description),
  skills: Schema.optional(PresetDraft.fields.skills),
  mcp_servers: Schema.optional(PresetDraft.fields.mcpServers),
  instructions: Schema.optional(PresetDraft.fields.instructions),
})
type PresetArgs = typeof PresetArgs.Type

const SettingsArgs = Schema.Struct({
  part: Schema.Literals(SETTINGS_PART_NAMES),
  settings: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
})

const ThemeArgs = Schema.Struct({
  scheme: Schema.optional(ColorScheme),
  theme: Schema.optional(Schema.Literals(COLOR_THEME_IDS)),
})

const Words = Schema.Trim.check(Schema.isNonEmpty())

const ScheduleArgs = Schema.Struct({
  action: Schema.Literals(["create", "list", "cancel"]),
  prompt: Schema.optional(Words),
  title: Schema.optional(Words.check(Schema.isMaxLength(200))),
  at: Schema.optional(Schema.String),
  repeat: Schema.optional(ScheduleRepeat),
  provider: Schema.optional(AgentProvider),
  model: Schema.optional(Schema.String),
  effort: Schema.optional(ReasoningEffort),
  worktree: Schema.optional(Schema.Boolean),
  preset: Schema.optional(Schema.String),
  bind_to_current_thread: Schema.optional(Schema.Boolean),
  id: Schema.optional(Schema.String),
})

const MoveArgs = Schema.Struct({
  next: Words,
  branch: Schema.optional(Words.check(Schema.isMaxLength(120))),
  base_ref: Schema.optional(Words.check(Schema.isMaxLength(120))),
  start_from_origin: Schema.optional(Schema.Boolean),
  carry_changes: Schema.optional(Schema.Boolean),
})

const SecretArgs = Schema.Struct({
  label: Words.check(Schema.isMaxLength(80)),
  reason: Words.check(Schema.isMaxLength(300)),
  url: Schema.optional(McpUrl),
})

export interface ScheduleDraft {
  readonly title: string
  readonly prompt: string
  readonly at: string
  readonly repeat: ScheduleRepeat | null
  readonly provider: AgentProvider | undefined
  readonly model: string | undefined
  readonly effort: ReasoningEffort | null
  readonly worktree: boolean
  readonly presetId?: string | undefined
  readonly bindToCurrentThread?: boolean
}

export interface WorktreeMoveRequest {
  readonly next: string
  readonly branch?: string | undefined
  readonly baseRef?: string | undefined
  readonly startFromOrigin?: boolean | undefined
  readonly carryChanges?: boolean | undefined
}

export interface SetupSource {
  readonly project: Effect.Effect<Project, string>
  readonly rename: (name: string) => Effect.Effect<unknown, string>
  readonly save: (settings: ProjectSettings) => Effect.Effect<unknown, string>
  readonly servers: Effect.Effect<ReadonlyArray<McpServer>>
  readonly addServer: (name: string, transport: McpTransportInput) => Effect.Effect<unknown, string>
  readonly turnServer: (name: string, on: boolean) => Effect.Effect<unknown, string>
  readonly removeServer: (name: string) => Effect.Effect<unknown, string>
  readonly skills: Effect.Effect<ReadonlyArray<Pick<Skill, "name" | "description">>>
  readonly presets: Effect.Effect<ReadonlyArray<Preset>>
  readonly checkPreset: (draft: PresetDraft) => Effect.Effect<void, string>
  readonly savePreset: (draft: PresetDraft) => Effect.Effect<unknown, string>
  readonly removePreset: (id: string) => Effect.Effect<unknown>
  readonly settings: SettingsSource
  readonly setTheme: (change: ThemeChange) => Effect.Effect<{ readonly heard: boolean }>
  readonly schedules: Effect.Effect<ReadonlyArray<ScheduledTask>>
  readonly schedule: (draft: ScheduleDraft) => Effect.Effect<ScheduledTask, string>
  readonly unschedule: (id: string) => Effect.Effect<unknown>
  readonly canMove: Effect.Effect<void, string>
  readonly moveNext: (request: WorktreeMoveRequest) => Effect.Effect<void>
  readonly keepSecret: (value: string) => Effect.Effect<string, string>
  readonly now?: () => Date
  readonly decide: (request: ToolPermissionRequest) => Effect.Effect<PermissionDecision>
}

const ok = (text: string): ToolText => ({ text, isError: false })
const fail = (text: string): ToolText => ({ text, isError: true })

export const withProjectChange = (
  settings: ProjectSettings,
  change: ProjectArgs,
): ProjectSettings => ({
  ...settings,
  ...(change.setup_script === undefined ? {} : { setupScript: change.setup_script }),
  ...(change.teardown_script === undefined ? {} : { teardownScript: change.teardown_script }),
  ...(change.checks === undefined
    ? {}
    : {
        checks: change.checks.map((check) => ({
          name: check.name,
          command: check.command,
          autoRun: check.after_each_turn === true,
        })),
      }),
  ...(change.branch_prefix === undefined ? {} : { branchPrefix: change.branch_prefix }),
  ...(change.merge_method === undefined ? {} : { mergeMethod: change.merge_method }),
  ...(change.draft_pull_requests === undefined
    ? {}
    : { draftPullRequests: change.draft_pull_requests }),
  ...(change.worktree_for_new_threads === undefined
    ? {}
    : { worktreeForNewThreads: change.worktree_for_new_threads }),
})

const describeProject = ({ name, settings }: Project): string =>
  JSON.stringify(
    {
      name,
      setup_script: settings.setupScript,
      teardown_script: settings.teardownScript,
      checks: settings.checks.map((check) => ({
        name: check.name,
        command: check.command,
        after_each_turn: check.autoRun,
      })),
      branch_prefix: settings.branchPrefix,
      merge_method: settings.mergeMethod,
      draft_pull_requests: settings.draftPullRequests,
      worktree_for_new_threads: settings.worktreeForNewThreads,
    },
    null,
    2,
  )

export const unknownPreset = (
  name: string | undefined,
  presets: ReadonlyArray<Pick<Preset, "name">>,
): string =>
  `${name === undefined ? "pass the preset's `name`" : `no preset is named "${name}"`}. ${
    presets.length === 0
      ? "There is none yet."
      : `There are: ${presets.map((preset) => preset.name).join(", ")}.`
  }`

const describePreset = (preset: Preset) => ({
  name: preset.name,
  icon: preset.icon,
  description: preset.description,
  skills: preset.skills,
  mcp_servers: preset.mcpServers,
  instructions: preset.instructions,
})

const withPresetChange = (preset: PresetDraft, change: PresetArgs): PresetDraft => ({
  ...(preset.id === undefined ? {} : { id: preset.id }),
  name: change.new_name ?? preset.name,
  icon: change.icon ?? preset.icon,
  description: change.description ?? preset.description,
  skills: change.skills ?? preset.skills,
  mcpServers: change.mcp_servers ?? preset.mcpServers,
  instructions: change.instructions ?? preset.instructions,
})

const SKILL_DESCRIPTION_IN_LIST = 120

const shortened = (words: string): string =>
  words.length <= SKILL_DESCRIPTION_IN_LIST
    ? words
    : `${words.slice(0, SKILL_DESCRIPTION_IN_LIST).trimEnd()}…`

export const makeSetupTools = (source: SetupSource) => {
  const allowed = (tool: SetupToolName, input: object, toolUseId: string | undefined) =>
    source.decide({
      toolName: SETUP_ASKS[tool],
      input: { ...input },
      toolUseId: toolUseId ?? randomUUID(),
    })

  const project = (args: unknown, toolUseId: string | undefined) =>
    Effect.gen(function* () {
      const decoded = Schema.decodeUnknownOption(ProjectArgs)(args)
      if (Option.isNone(decoded)) {
        return fail(
          "Nothing changed: a field does not match the input schema. Check names are short words, a branch prefix has no spaces, and `merge_method` is squash, merge or rebase.",
        )
      }
      const change = decoded.value
      const current = yield* source.project
      if (isNoProject(current.id)) return fail("This thread has no project.")
      if (Object.values(change).every((value) => value === undefined)) {
        return ok(describeProject(current))
      }
      const decision = yield* allowed("project_update", change, toolUseId)
      if (decision.behavior === "deny") return fail(decision.message)
      const latest = yield* source.project
      yield* source.save(withProjectChange(latest.settings, change))
      if (change.name !== undefined) yield* source.rename(change.name)
      return ok(`Changed. The settings are now:\n${describeProject(yield* source.project)}`)
    }).pipe(Effect.catch((reason) => Effect.succeed(fail(`Nothing changed: ${reason}`))))

  const server = (args: unknown, toolUseId: string | undefined) =>
    Effect.gen(function* () {
      const decoded = Schema.decodeUnknownOption(ServerArgs)(args)
      if (Option.isNone(decoded)) {
        return fail(
          "Nothing changed: pass `action` (add, enable, disable or remove) and `name` (letters, digits, - and _), and to add one, `command` or an http(s) `url`.",
        )
      }
      const { action, name, command, args: words = [], url } = decoded.value
      const known = (yield* source.servers).filter((each) => each.source === "humanity")
      const exists = known.some((each) => each.name === name)
      if (action === "add") {
        if (exists) return fail(`Nothing changed: a server named "${name}" is already there.`)
        const badName = mcpServerNameProblem(name)
        if (badName !== undefined) return fail(`Nothing changed: ${badName}`)
        if ((command === undefined) === (url === undefined)) {
          return fail("Nothing changed: pass either `command` or `url`.")
        }
        if ([command, ...words, url].some((each) => secretsInLine(each ?? "").length > 0)) {
          return fail(
            "Nothing changed: that looks like it holds a key. Add the server without it; the human enters it in Settings, under MCP.",
          )
        }
      } else if (!exists) {
        return fail(
          `Nothing changed: no server is named "${name}". ${known.length === 0 ? "There is none yet." : `There are: ${known.map((each) => each.name).join(", ")}.`}`,
        )
      }
      const current = known.find((each) => each.name === name)?.transport
      const about =
        action === "add" || current === undefined
          ? decoded.value
          : current._tag === "stdio"
            ? { action, name, command: current.command, args: current.args }
            : { action, name, url: current.url }
      const decision = yield* allowed("mcp_server_update", about, toolUseId)
      if (decision.behavior === "deny") return fail(decision.message)
      switch (action) {
        case "add":
          yield* source.addServer(
            name,
            command === undefined
              ? { _tag: "http", url: url ?? "", headers: [] }
              : { _tag: "stdio", command, args: words, env: [] },
          )
          return ok(
            `Added "${name}". Its tools are there from this thread's next message. If it needs a key, the human enters it in Settings, under MCP.`,
          )
        case "remove":
          yield* source.removeServer(name)
          return ok(`Removed "${name}". ${NEXT_MESSAGE}`)
        case "enable":
        case "disable":
          yield* source.turnServer(name, action === "enable")
          if (
            action === "enable" &&
            (yield* source.servers).some((each) => each.name === name && !each.enabled)
          ) {
            return ok(
              `Turned on "${name}", but this project has it off. The human can turn it on in Settings, under Projects.`,
            )
          }
          return ok(`Turned ${action === "enable" ? "on" : "off"} "${name}". ${NEXT_MESSAGE}`)
      }
    }).pipe(Effect.catch((reason) => Effect.succeed(fail(`Nothing changed: ${reason}`))))

  const preset = (args: unknown, toolUseId: string | undefined) =>
    Effect.gen(function* () {
      const decoded = Schema.decodeUnknownOption(PresetArgs)(args)
      if (Option.isNone(decoded)) {
        return fail(
          `Nothing changed: the arguments do not match preset_update's input schema. A name has at most ${MAX_PRESET_NAME} characters, a description is one line, and each skill has a \`name\` and a \`use\` (first or optional).`,
        )
      }
      const change = decoded.value
      const { action, name } = change
      const known = yield* source.presets
      const skills = yield* source.skills
      const servers = (yield* source.servers).filter((each) => each.source === "humanity")
      if (action === "list") {
        return ok(
          JSON.stringify(
            {
              presets: known.map(describePreset),
              skills: [...new Map(skills.map((skill) => [skill.name, skill])).values()].map(
                (skill) => `${skill.name}: ${shortened(skill.description)}`,
              ),
              mcp_servers: servers.map((each) => `${each.name}${each.enabled ? "" : " (off)"}`),
            },
            null,
            2,
          ),
        )
      }
      if (name === undefined) return fail(`Nothing changed: ${unknownPreset(undefined, known)}`)
      const current = findPreset(known, name)
      if (action !== "create" && current === undefined) {
        return fail(`Nothing changed: ${unknownPreset(name, known)}`)
      }
      if (action === "create" && change.new_name !== undefined) {
        return fail("Nothing changed: `new_name` is only for `update`.")
      }
      if (action === "delete" && current !== undefined) {
        const decision = yield* allowed("preset_update", { action, name: current.name }, toolUseId)
        if (decision.behavior === "deny") return fail(decision.message)
        yield* source.removePreset(current.id)
        return ok(`Deleted "${current.name}".`)
      }
      const missingSkills = (change.skills ?? [])
        .map((skill) => skill.name)
        .filter(
          (each) =>
            !skills.some((skill) => skill.name === each) &&
            current?.skills.some((skill) => skill.name === each) !== true,
        )
      if (missingSkills.length > 0) {
        return fail(
          `Nothing changed: there is no skill named ${missingSkills.join(", ")}. \`list\` shows the skills there are.`,
        )
      }
      const missingServers = (change.mcp_servers ?? []).filter(
        (each) =>
          !servers.some((server) => server.name === each) &&
          current?.mcpServers.includes(each) !== true,
      )
      if (missingServers.length > 0) {
        return fail(
          `Nothing changed: Humanity has no MCP server named ${missingServers.join(", ")}. mcp_server_update adds one.`,
        )
      }
      const { action: _, name: __, description, ...fields } = change
      if (action === "update" && Object.keys(fields).length === 0 && description === undefined) {
        return fail("Nothing changed: pass what should change.")
      }
      const draftFrom = (presets: ReadonlyArray<Preset>): PresetDraft | undefined => {
        if (action === "update") {
          const latest = presets.find((each) => each.id === current?.id)
          return latest === undefined ? undefined : withPresetChange(latest, change)
        }
        return withPresetChange(
          {
            name,
            icon: DEFAULT_PRESET_ICON,
            description: "",
            skills: [],
            mcpServers: [],
            instructions: "",
          },
          change,
        )
      }
      const wanted = draftFrom(known)
      if (wanted === undefined) return fail(`Nothing changed: ${unknownPreset(name, known)}`)
      yield* source.checkPreset(wanted)
      const added = wanted.mcpServers.filter((each) => current?.mcpServers.includes(each) !== true)
      const starts =
        action === "update" ? serversStartedBy({ mcpServers: added }, yield* source.servers) : []
      const decision = yield* allowed(
        "preset_update",
        {
          action,
          name: current !== undefined && action === "update" ? current.name : name,
          ...(description === undefined ? {} : { about: description }),
          ...fields,
          ...(action === "update" && current !== undefined
            ? { was: { skills: current.skills, mcp_servers: current.mcpServers } }
            : {}),
          ...(starts.length === 0 ? {} : { starts }),
        },
        toolUseId,
      )
      if (decision.behavior === "deny") return fail(decision.message)
      const draft = draftFrom(yield* source.presets)
      if (draft === undefined) return fail("Nothing changed: the preset was deleted meanwhile.")
      yield* source.savePreset(draft)
      return ok(
        `${action === "create" ? "Created" : "Changed"} "${draft.name}". New threads can start with it.`,
      )
    }).pipe(Effect.catch((reason) => Effect.succeed(fail(`Nothing changed: ${reason}`))))

  const settings = (args: unknown, toolUseId: string | undefined) =>
    Effect.gen(function* () {
      const decoded = Schema.decodeUnknownOption(SettingsArgs)(args)
      if (Option.isNone(decoded)) {
        return fail(`Nothing changed: pass \`part\`, one of ${SETTINGS_PART_NAMES.join(", ")}.`)
      }
      const { part, settings: change = {} } = decoded.value
      const read = Effect.map(source.settings.read(part), (values) =>
        JSON.stringify(values, null, 2),
      )
      if (Object.keys(change).length === 0) return ok(yield* read)
      yield* source.settings.check(part, change)
      const decision = yield* allowed("settings_update", { part, settings: change }, toolUseId)
      if (decision.behavior === "deny") return fail(decision.message)
      yield* source.settings.save(part, change)
      return ok(`Changed. They are now:\n${yield* read}`)
    }).pipe(Effect.catch((reason) => Effect.succeed(fail(`Nothing changed: ${reason}`))))

  const theme = (args: unknown, toolUseId: string | undefined) =>
    Effect.gen(function* () {
      const decoded = Schema.decodeUnknownOption(ThemeArgs)(args)
      const change = Option.getOrUndefined(decoded)
      if (change === undefined || (change.scheme === undefined && change.theme === undefined)) {
        return fail(
          `Nothing changed: pass \`scheme\` (${ColorScheme.literals.join(", ")}) or \`theme\` (${COLOR_THEME_IDS.join(", ")}).`,
        )
      }
      const decision = yield* allowed("theme_set", change, toolUseId)
      if (decision.behavior === "deny") return fail(decision.message)
      const { heard } = yield* source.setTheme({
        scheme: change.scheme ?? null,
        theme: change.theme ?? null,
      })
      if (!heard) return fail("Nothing changed: no Humanity window is open.")
      return ok(
        `Changed${change.theme === undefined ? "" : ` to ${colorThemeName(change.theme)}`}. The human sees it now.`,
      )
    })

  const describeTask = (task: ScheduledTask): string =>
    [
      `- ${task.id} "${task.title}"`,
      task.nextRunAt === null ? "will not run again" : describeWhen(task.nextRunAt, task.repeat),
      ...(task.problem === null ? [] : [`last time: ${task.problem}`]),
    ].join(" · ")

  const schedule = (args: unknown, toolUseId: string | undefined) =>
    Effect.gen(function* () {
      const decoded = Schema.decodeUnknownOption(ScheduleArgs)(args)
      if (Option.isNone(decoded)) {
        return fail("Nothing changed: the arguments do not match schedule_task's input schema.")
      }
      const wanted = decoded.value
      const tasks = yield* source.schedules
      if (wanted.action === "list") {
        return ok(
          tasks.length === 0 ? "Nothing is scheduled here." : tasks.map(describeTask).join("\n"),
        )
      }
      if (wanted.action === "cancel") {
        const task = tasks.find((each) => each.id === wanted.id)
        if (task === undefined) {
          return fail("Nothing changed: no scheduled thread here has that `id`. `list` shows them.")
        }
        const decision = yield* allowed(
          "schedule_task",
          { action: "cancel", id: task.id, title: task.title },
          toolUseId,
        )
        if (decision.behavior === "deny") return fail(decision.message)
        yield* source.unschedule(task.id)
        return ok(`Canceled "${task.title}".`)
      }
      const now = (source.now ?? (() => new Date()))()
      const at = new Date(wanted.at ?? "")
      if (wanted.prompt === undefined || Number.isNaN(at.getTime())) {
        return fail(
          "Nothing was scheduled: pass `prompt`, and `at` as a local date and time such as `2027-01-05T09:00`.",
        )
      }
      if (at <= now) {
        return fail(
          `Nothing was scheduled: that time has passed. It is ${now.toString()} on this computer.`,
        )
      }
      if (tasks.length >= MAX_SCHEDULED_TASKS) {
        return fail(`Nothing was scheduled: this project already has ${tasks.length}.`)
      }
      const title = wanted.title ?? wanted.prompt.split("\n")[0]?.slice(0, 80) ?? "Scheduled thread"
      const presets = wanted.preset === undefined ? [] : yield* source.presets
      const preset = wanted.preset === undefined ? undefined : findPreset(presets, wanted.preset)
      if (wanted.preset !== undefined && preset === undefined) {
        return fail(`Nothing was scheduled: ${unknownPreset(wanted.preset, presets)}`)
      }
      if (preset !== undefined && wanted.bind_to_current_thread === true) {
        return fail("Nothing was scheduled: this thread keeps the preset it started with.")
      }
      const starts = preset === undefined ? [] : serversStartedBy(preset, yield* source.servers)
      const decision = yield* allowed(
        "schedule_task",
        {
          ...wanted,
          title,
          ...(preset === undefined ? {} : { preset: preset.name }),
          ...(starts.length === 0 ? {} : { starts }),
        },
        toolUseId,
      )
      if (decision.behavior === "deny") return fail(decision.message)
      const task = yield* source.schedule({
        title,
        prompt: wanted.prompt,
        at: at.toISOString(),
        repeat: wanted.repeat ?? null,
        provider: wanted.provider,
        model: wanted.model,
        effort: wanted.effort ?? null,
        worktree: wanted.worktree === true,
        ...(preset === undefined ? {} : { presetId: preset.id }),
        ...(wanted.bind_to_current_thread === true ? { bindToCurrentThread: true } : {}),
      })
      return ok(`Scheduled:\n${describeTask(task)}\nThe human sees it in Settings, under Chat.`)
    }).pipe(Effect.catch((reason) => Effect.succeed(fail(`Nothing was scheduled: ${reason}`))))

  const move = (args: unknown, toolUseId: string | undefined) =>
    Effect.gen(function* () {
      const decoded = Schema.decodeUnknownOption(MoveArgs)(args)
      if (Option.isNone(decoded)) return fail("Pass `next`: what is left to do after the move.")
      yield* source.canMove
      const decision = yield* allowed("worktree_handoff", decoded.value, toolUseId)
      if (decision.behavior === "deny") return fail(decision.message)
      yield* source.moveNext({
        next: decoded.value.next,
        branch: decoded.value.branch,
        baseRef: decoded.value.base_ref,
        startFromOrigin: decoded.value.start_from_origin,
        carryChanges: decoded.value.carry_changes ?? true,
      })
      return ok(
        "The thread moves when your turn ends. End it now, without more tool calls; Humanity sends you `next` in the worktree.",
      )
    }).pipe(Effect.catch((reason) => Effect.succeed(fail(`The thread stays: ${reason}`))))

  const secret = (args: unknown, toolUseId: string | undefined) =>
    Effect.gen(function* () {
      const decoded = Schema.decodeUnknownOption(SecretArgs)(args)
      if (Option.isNone(decoded)) {
        return fail(
          "Nobody was asked: pass `label` and `reason`, both short, and `url` only as an http(s) address.",
        )
      }
      const decision = yield* allowed("request_secret", decoded.value, toolUseId)
      if (decision.behavior === "deny") return fail(decision.message)
      const value = decision.updatedInput?.["secret"]
      if (typeof value !== "string" || value.trim() === "") {
        return fail("The human gave no value. Go on without it, or ask what to do.")
      }
      const path = yield* source.keepSecret(value.trim())
      return ok(
        `The human gave the ${decoded.value.label}. It is in ${path}, for this thread only. Read the file inside the command that uses it; never print it, copy it or commit it.`,
      )
    }).pipe(Effect.catch((reason) => Effect.succeed(fail(`The secret was not kept: ${reason}`))))

  const calls: Readonly<
    Record<SetupToolName, (args: unknown, toolUseId: string | undefined) => Effect.Effect<ToolText>>
  > = {
    project_update: project,
    mcp_server_update: server,
    preset_update: preset,
    settings_update: settings,
    theme_set: theme,
    schedule_task: schedule,
    worktree_handoff: move,
    request_secret: secret,
  }

  return (
    tool: SetupToolName,
    args: unknown,
    toolUseId?: string | undefined,
  ): Effect.Effect<ToolText> => calls[tool](args, toolUseId)
}
