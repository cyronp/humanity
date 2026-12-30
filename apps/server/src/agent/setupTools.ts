import {
  BranchPrefix,
  CheckSuite,
  isNoProject,
  MAX_CHECK_SUITES,
  MAX_SETUP_SCRIPT_LENGTH,
  McpServerName,
  type McpServer,
  type McpTransportInput,
  McpUrl,
  MergeMethod,
  type Project,
  type ProjectSettings,
  secretsInLine,
  SETUP_ASKS,
  type SetupToolName,
} from "@humanity/contracts"
import { Effect, Option, Schema } from "effect"
import { randomUUID } from "node:crypto"
import type { ToolText } from "../terminal/agentTools.ts"
import type { PermissionDecision, ToolPermissionRequest } from "./AgentRunner.ts"

export const SETUP_TOOL_DEFINITIONS = [
  {
    name: "project_update",
    title: "Change the project's settings",
    description:
      "Changes this project's settings in Humanity when the human asks: its name, the scripts that run when a worktree is made or removed, the checks, the branch prefix and how pull requests are opened and merged. Pass only what should change; `checks` replaces the whole list, and an empty script removes it. Permission rules, sensitive files and trust in the repository are the human's alone. With no field it reads the current settings.",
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
      "Adds, turns on or off, or removes an MCP server that Humanity gives every agent, when the human asks. The human always confirms it. A server runs `command` with `args`, or answers at `url`. Never pass a key or token: add the server without it, and the human enters it in Settings, under MCP. The change reaches this thread with its next message.",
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

const ServerArgs = Schema.Struct({
  action: Schema.Literals(["add", "enable", "disable", "remove"]),
  name: McpServerName,
  command: Schema.optional(Schema.NonEmptyString),
  args: Schema.optional(Schema.Array(Schema.String)),
  url: Schema.optional(McpUrl),
})

export interface SetupSource {
  readonly project: Effect.Effect<Project, string>
  readonly rename: (name: string) => Effect.Effect<unknown, string>
  readonly save: (settings: ProjectSettings) => Effect.Effect<unknown, string>
  readonly servers: Effect.Effect<ReadonlyArray<McpServer>>
  readonly addServer: (name: string, transport: McpTransportInput) => Effect.Effect<unknown, string>
  readonly turnServer: (name: string, on: boolean) => Effect.Effect<unknown, string>
  readonly removeServer: (name: string) => Effect.Effect<unknown, string>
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
            `Added "${name}". It is there from this thread's next message. If it needs a key, the human enters it in Settings, under MCP.`,
          )
        case "remove":
          yield* source.removeServer(name)
          return ok(`Removed "${name}".`)
        case "enable":
        case "disable":
          yield* source.turnServer(name, action === "enable")
          return ok(`Turned ${action === "enable" ? "on" : "off"} "${name}".`)
      }
    }).pipe(Effect.catch((reason) => Effect.succeed(fail(`Nothing changed: ${reason}`))))

  return (
    tool: SetupToolName,
    args: unknown,
    toolUseId?: string | undefined,
  ): Effect.Effect<ToolText> =>
    tool === "project_update" ? project(args, toolUseId) : server(args, toolUseId)
}
