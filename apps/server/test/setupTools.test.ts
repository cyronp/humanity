import { assert, describe, it } from "@effect/vitest"
import {
  asksAnyway,
  DEFAULT_PROJECT_SETTINGS,
  type McpServer,
  type Preset,
  type Project,
  type ScheduledTask,
  SETUP_ASKS,
  setupCall,
} from "@humanity/contracts"
import { Effect } from "effect"
import type { ToolPermissionRequest } from "../src/agent/AgentRunner.ts"
import { makeSetupTools } from "../src/agent/setupTools.ts"

const setup = (
  allow = true,
  { windows = true, given = {} }: { windows?: boolean; given?: Record<string, unknown> } = {},
) => {
  const editor: Record<string, unknown> = { fontSize: 13, wordWrap: false }
  const tasks: Array<ScheduledTask> = []
  let presets: ReadonlyArray<Preset> = []
  const asked: Array<ToolPermissionRequest> = []
  const done: Array<ReadonlyArray<unknown>> = []
  let project = {
    id: "p1",
    name: "App",
    settings: {
      ...DEFAULT_PROJECT_SETTINGS,
      permissionRules: [{ action: "deny", kind: "command", pattern: "git push*" }],
    },
  } as unknown as Project
  const server: McpServer = {
    name: "docs",
    source: "humanity",
    enabled: true,
    transport: { _tag: "stdio", command: "npx", args: ["docs-mcp"], env: ["KEY"] },
  }
  const record =
    (name: string) =>
    (...args: ReadonlyArray<unknown>) =>
      Effect.sync(() => void done.push([name, ...args]))
  const call = makeSetupTools({
    project: Effect.sync(() => project),
    rename: (name) => Effect.sync(() => void (project = { ...project, name })),
    save: (settings) => Effect.sync(() => void (project = { ...project, settings })),
    servers: Effect.succeed([server, { ...server, name: "studio", enabled: false }]),
    skills: Effect.succeed([
      { name: "luau", description: "Writes Luau." },
      { name: "rojo", description: "Syncs files." },
    ]),
    presets: Effect.sync(() => presets),
    checkPreset: (draft) =>
      presets.some((each) => each.name === draft.name && each.id !== draft.id)
        ? Effect.fail("that name is taken.")
        : Effect.void,
    savePreset: (draft) =>
      Effect.sync(() => {
        const id = draft.id ?? `preset-${presets.length + 1}`
        presets = [
          ...presets.filter((each) => each.id !== id),
          { ...draft, id, updatedAt: "2027-01-04T12:00:00Z" },
        ]
      }),
    removePreset: (id) =>
      Effect.sync(() => void (presets = presets.filter((each) => each.id !== id))),
    addServer: record("add"),
    turnServer: record("turn"),
    removeServer: record("remove"),
    settings: {
      read: () => Effect.sync(() => ({ ...editor })),
      check: (_part, change) =>
        "shell" in change ? Effect.fail("there is no setting shell to change here.") : Effect.void,
      save: (_part, change) => Effect.sync(() => void Object.assign(editor, change)),
    },
    setTheme: (change) => Effect.as(record("theme")(change), { heard: windows }),
    schedules: Effect.sync(() => tasks),
    schedule: (draft) =>
      Effect.sync(() => {
        const task = {
          ...draft,
          id: `task-${tasks.length + 1}`,
          nextRunAt: draft.at,
          problem: null,
        } as unknown as ScheduledTask
        tasks.push(task)
        return task
      }),
    unschedule: (id) =>
      Effect.sync(
        () =>
          void tasks.splice(
            tasks.findIndex((each) => each.id === id),
            1,
          ),
      ),
    canMove: Effect.void,
    moveNext: record("move"),
    keepSecret: (value) => Effect.as(record("secret")(value), "/secrets/one"),
    now: () => new Date("2027-01-04T12:00:00"),
    decide: (request) =>
      Effect.sync(() => {
        asked.push(request)
        return allow
          ? ({ behavior: "allow", updatedInput: { ...request.input, ...given } } as const)
          : ({ behavior: "deny", message: "The human said no." } as const)
      }),
  })
  return { call, asked, done, editor, tasks, project: () => project, presets: () => presets }
}

describe("project and MCP server tools", () => {
  it.effect("reads the settings without asking, and changes only what was passed", () =>
    Effect.gen(function* () {
      const { call, asked, project } = setup()
      const read = yield* call("project_update", {})
      assert.include(read.text, '"name": "App"')
      assert.notInclude(read.text, "git push")
      assert.strictEqual(asked.length, 0)

      const changed = yield* call(
        "project_update",
        {
          name: "Site",
          merge_method: "squash",
          checks: [{ name: "test", command: "npm test", after_each_turn: true }],
        },
        "t1",
      )
      assert.isFalse(changed.isError)
      assert.strictEqual(asked[0]?.toolName, SETUP_ASKS.project_update)
      assert.strictEqual(asked[0]?.toolUseId, "t1")
      assert.strictEqual(project().name, "Site")
      assert.strictEqual(project().settings.mergeMethod, "squash")
      assert.deepStrictEqual(project().settings.checks, [
        { name: "test", command: "npm test", autoRun: true },
      ])
      assert.strictEqual(project().settings.permissionRules.length, 1)
    }),
  )

  it.effect("cannot touch the human's own limits", () =>
    Effect.gen(function* () {
      const { call, project } = setup()
      yield* call("project_update", {
        merge_method: "merge",
        permissionRules: [],
        trustRepositorySettings: true,
        sensitivePaths: [],
      })
      assert.strictEqual(project().settings.permissionRules.length, 1)
      assert.isFalse(project().settings.trustRepositorySettings)
      assert.deepStrictEqual(
        project().settings.sensitivePaths,
        DEFAULT_PROJECT_SETTINGS.sensitivePaths,
      )
    }),
  )

  it.effect("changes nothing once the human says no", () =>
    Effect.gen(function* () {
      const { call, done, project } = setup(false)
      const refused = yield* call("project_update", { name: "Site" })
      assert.deepStrictEqual(refused, { text: "The human said no.", isError: true })
      assert.strictEqual(project().name, "App")
      yield* call("mcp_server_update", { action: "remove", name: "docs" })
      assert.strictEqual(done.length, 0)
    }),
  )

  it.effect("adds, turns off and removes MCP servers", () =>
    Effect.gen(function* () {
      const { call, asked, done } = setup()
      yield* call("mcp_server_update", { action: "add", name: "web", url: "https://a.dev/mcp" })
      yield* call("mcp_server_update", { action: "add", name: "cli", command: "npx", args: ["x"] })
      yield* call("mcp_server_update", { action: "disable", name: "docs" })
      yield* call("mcp_server_update", { action: "remove", name: "docs" })
      assert.deepStrictEqual(done, [
        ["add", "web", { _tag: "http", url: "https://a.dev/mcp", headers: [] }],
        ["add", "cli", { _tag: "stdio", command: "npx", args: ["x"], env: [] }],
        ["turn", "docs", false],
        ["remove", "docs"],
      ])
      assert.deepInclude(asked[3]?.input, { command: "npx", args: ["docs-mcp"] })
    }),
  )

  it.effect("refuses a server it cannot add, before asking", () =>
    Effect.gen(function* () {
      const { call, asked } = setup()
      for (const args of [
        { action: "add", name: "docs", command: "npx" },
        { action: "add", name: "new" },
        { action: "add", name: "new", command: "npx", url: "https://a.dev" },
        { action: "add", name: "bad name", command: "npx" },
        { action: "add", name: "new", command: "npx", args: [`ghp_${"a1B2".repeat(9)}`] },
        { action: "remove", name: "nope" },
      ]) {
        assert.isTrue((yield* call("mcp_server_update", args)).isError)
      }
      assert.strictEqual(asked.length, 0)
    }),
  )

  it.effect("reads one part of the settings, and changes what was passed", () =>
    Effect.gen(function* () {
      const { call, asked, editor } = setup()
      assert.include((yield* call("settings_update", { part: "editor" })).text, '"fontSize": 13')
      assert.isTrue((yield* call("settings_update", { part: "accounts" })).isError)
      assert.isTrue(
        (yield* call("settings_update", { part: "terminal", settings: { shell: "x" } })).isError,
      )
      assert.lengthOf(asked, 0)
      yield* call("settings_update", { part: "editor", settings: { fontSize: 15 } })
      assert.strictEqual(asked[0]?.toolName, "SettingsUpdate")
      assert.strictEqual(editor["fontSize"], 15)
    }),
  )

  it.effect("sets the theme only in an open window", () =>
    Effect.gen(function* () {
      const { call, done } = setup()
      const changed = yield* call("theme_set", { theme: "tokyo-night" })
      assert.include(changed.text, "Tokyo Night")
      assert.deepStrictEqual(done, [["theme", { scheme: null, theme: "tokyo-night" }]])
      assert.isTrue((yield* call("theme_set", { theme: "nope" })).isError)
      assert.isTrue((yield* call("theme_set", {})).isError)
      const closed = setup(true, { windows: false })
      assert.isTrue((yield* closed.call("theme_set", { scheme: "dark" })).isError)
    }),
  )

  it.effect("schedules, lists and cancels threads", () =>
    Effect.gen(function* () {
      const { call, asked, tasks } = setup()
      const wanted = {
        action: "create",
        prompt: "Update the deps",
        at: "2027-01-05T09:00",
        repeat: "weekday",
      }
      assert.isTrue((yield* call("schedule_task", { ...wanted, at: "2027-01-04T11:00" })).isError)
      assert.isTrue((yield* call("schedule_task", { ...wanted, at: "tomorrow" })).isError)
      assert.lengthOf(asked, 0)
      const made = yield* call("schedule_task", wanted)
      assert.include(made.text, "Every weekday at 9:00 AM")
      assert.strictEqual(tasks[0]?.nextRunAt, new Date("2027-01-05T09:00").toISOString())
      assert.include((yield* call("schedule_task", { action: "list" })).text, "task-1")
      assert.isTrue((yield* call("schedule_task", { action: "cancel", id: "no" })).isError)
      yield* call("schedule_task", { action: "cancel", id: "task-1" })
      assert.lengthOf(tasks, 0)
      assert.isTrue(asksAnyway("ask", "ScheduleTask", wanted))
      assert.isFalse(asksAnyway("auto", "ScheduleTask", wanted))
      assert.isTrue(asksAnyway("auto", "ScheduleTask", { ...wanted, starts: ["studio"] }))
      assert.isFalse(asksAnyway("ask", "ScheduleTask", { action: "cancel", id: "task-1" }))
    }),
  )

  it.effect("gives the agent the secret's file, never its value", () =>
    Effect.gen(function* () {
      const wanted = { label: "npm token", reason: "Publish the package." }
      const { call, asked, done } = setup(true, { given: { secret: " npm_abc123 " } })
      const told = yield* call("request_secret", wanted)
      assert.isFalse(told.isError)
      assert.include(told.text, "/secrets/one")
      assert.notInclude(told.text, "npm_abc123")
      assert.deepStrictEqual(done, [["secret", "npm_abc123"]])
      assert.isTrue(asksAnyway("auto", "SecretRequest", asked[0]?.input))
      assert.isTrue((yield* setup().call("request_secret", wanted)).isError)
      assert.isTrue(
        (yield* call("request_secret", { ...wanted, url: "javascript:alert(1)" })).isError,
      )
    }),
  )

  it("asks for what runs later on its own, outside Auto mode", () => {
    for (const [tool, input] of [
      ["McpServerUpdate", { action: "add", name: "x" }],
      ["ProjectUpdate", { setup_script: "npm ci" }],
      ["ProjectUpdate", { checks: [] }],
      ["PresetUpdate", { action: "create", name: "x" }],
    ] as const) {
      assert.isTrue(asksAnyway("ask", tool, input))
      assert.isTrue(asksAnyway("accept_edits", tool, input))
      assert.isTrue(asksAnyway("plan", tool, input))
      assert.isFalse(asksAnyway("auto", tool, input))
    }
    assert.isFalse(asksAnyway("ask", "ProjectUpdate", { merge_method: "squash" }))
    assert.isFalse(asksAnyway("ask", "Bash", { command: "ls" }))
  })

  it("asks in Auto mode before undoing a choice of the human's or deleting for good", () => {
    assert.isTrue(asksAnyway("auto", "McpServerUpdate", { action: "start", name: "x" }))
    assert.isTrue(asksAnyway("auto", "McpServerUpdate", { action: "enable", name: "x" }))
    assert.isTrue(asksAnyway("auto", "McpServerUpdate", { action: "remove", name: "x" }))
    assert.isTrue(asksAnyway("auto", "PresetUpdate", { action: "delete", name: "x" }))
  })

  it("names the rows of a project change", () => {
    assert.deepStrictEqual(
      setupCall("ProjectUpdate", {
        checks: [{ name: "test", command: "npm test", after_each_turn: true }],
        draft_pull_requests: true,
      })?.rows,
      [
        { label: "Checks", value: "test: npm test (after each turn)" },
        { label: "Draft pull requests", value: "On" },
      ],
    )
  })
})

describe("preset tool", () => {
  const roblox = {
    action: "create",
    name: "Roblox",
    description: "Luau games",
    skills: [
      { name: "luau", use: "first" },
      { name: "rojo", use: "optional" },
    ],
    mcp_servers: ["studio"],
    instructions: "Test in Studio.",
  }

  it.effect("lists the presets and what one can use, without asking", () =>
    Effect.gen(function* () {
      const { call, asked } = setup()
      const listed = yield* call("preset_update", { action: "list" })
      assert.isFalse(listed.isError)
      assert.include(listed.text, "luau: Writes Luau.")
      assert.include(listed.text, "studio (off)")
      assert.strictEqual(asked.length, 0)
    }),
  )

  it.effect("creates, changes only what it is given, renames and deletes", () =>
    Effect.gen(function* () {
      const { call, asked, presets } = setup()
      assert.isFalse((yield* call("preset_update", roblox)).isError)
      const changed = yield* call("preset_update", {
        action: "update",
        name: "roblox",
        new_name: "Games",
        skills: [{ name: "luau", use: "optional" }],
      })
      assert.isFalse(changed.isError)
      const [preset] = presets()
      assert.lengthOf(presets(), 1)
      assert.strictEqual(preset?.name, "Games")
      assert.deepStrictEqual(preset?.skills, [{ name: "luau", use: "optional" }])
      assert.deepStrictEqual(preset?.mcpServers, ["studio"])
      assert.strictEqual(preset?.instructions, "Test in Studio.")

      const shown = setupCall(asked[1]?.toolName ?? "", asked[1]?.input)
      assert.deepStrictEqual(shown?.rows, [
        { label: "Name", value: "Roblox" },
        { label: "New name", value: "Games" },
        { label: "Skills", value: "luau (optional)" },
        { label: "Skills removed", value: "rojo" },
      ])
      yield* call("preset_update", { action: "delete", name: "Games" })
      assert.lengthOf(presets(), 0)
      assert.isTrue(asked.every(({ toolName, input }) => asksAnyway("ask", toolName, input)))
      assert.lengthOf(asked, 3)
    }),
  )

  it.effect("says which servers that are off a changed preset would start", () =>
    Effect.gen(function* () {
      const { call, asked } = setup()
      yield* call("preset_update", { action: "create", name: "Site", mcp_servers: ["docs"] })
      yield* call("preset_update", { action: "update", name: "Site", mcp_servers: ["studio"] })
      yield* call("preset_update", { action: "update", name: "Site", description: "Web pages" })
      assert.deepStrictEqual(
        asked.map(({ toolName, input }) => asksAnyway("auto", toolName, input)),
        [false, true, false],
      )
    }),
  )

  it.effect("does not ask about what cannot be saved", () =>
    Effect.gen(function* () {
      const { call, asked } = setup()
      for (const change of [
        { ...roblox, skills: [{ name: "nope", use: "first" }] },
        { ...roblox, mcp_servers: ["nope"] },
        { ...roblox, action: "update" },
        { action: "create" },
        { ...roblox, name: "a\nb" },
      ]) {
        assert.isTrue((yield* call("preset_update", change)).isError)
      }
      assert.strictEqual(asked.length, 0)
    }),
  )

  it.effect("saves nothing once the human says no", () =>
    Effect.gen(function* () {
      const { call, presets } = setup(false)
      assert.isTrue((yield* call("preset_update", roblox)).isError)
      assert.lengthOf(presets(), 0)
    }),
  )

  it.effect("a scheduled thread says which preset it takes and what that starts", () =>
    Effect.gen(function* () {
      const { call, asked, tasks } = setup()
      yield* call("preset_update", roblox)
      const at = "2027-01-05T09:00"
      const unknown = yield* call("schedule_task", {
        action: "create",
        prompt: "Play it",
        at,
        preset: "Unity",
      })
      assert.isTrue(unknown.isError)
      assert.lengthOf(asked, 1)
      yield* call("schedule_task", { action: "create", prompt: "Play it", at, preset: "roblox" })
      assert.strictEqual(tasks[0]?.presetId, "preset-1")
      const rows = setupCall(asked[1]?.toolName ?? "", asked[1]?.input)?.rows ?? []
      assert.deepInclude(rows, { label: "Preset", value: "Roblox" })
      assert.deepInclude(rows, { label: "MCP servers started", value: "studio" })
    }),
  )
})
