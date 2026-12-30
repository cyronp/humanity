import { assert, describe, it } from "@effect/vitest"
import {
  alwaysAsks,
  DEFAULT_PROJECT_SETTINGS,
  type McpServer,
  type Project,
  SETUP_ASKS,
  setupCall,
} from "@humanity/contracts"
import { Effect } from "effect"
import type { ToolPermissionRequest } from "../src/agent/AgentRunner.ts"
import { makeSetupTools } from "../src/agent/setupTools.ts"

const setup = (allow = true) => {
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
    servers: Effect.succeed([server]),
    addServer: record("add"),
    turnServer: record("turn"),
    removeServer: record("remove"),
    decide: (request) =>
      Effect.sync(() => {
        asked.push(request)
        return allow
          ? ({ behavior: "allow" } as const)
          : ({ behavior: "deny", message: "The human said no." } as const)
      }),
  })
  return { call, asked, done, project: () => project }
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

  it("always asks for what runs later on its own", () => {
    assert.isTrue(alwaysAsks("McpServerUpdate", { action: "add", name: "x" }))
    assert.isTrue(alwaysAsks("ProjectUpdate", { setup_script: "npm ci" }))
    assert.isTrue(alwaysAsks("ProjectUpdate", { checks: [] }))
    assert.isFalse(alwaysAsks("ProjectUpdate", { merge_method: "squash" }))
    assert.isFalse(alwaysAsks("Bash", { command: "ls" }))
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
