import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { ChildProcessSpawner } from "effect/process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect } from "vitest"
import {
  kiroAgentJsonProblem,
  kiroAgentMarkdownProblem,
  kiroFoldersIn,
  kiroHookFileProblem,
  kiroMcpConfigProblem,
  kiroSettingsProblem,
  readKiroProjectSettingsProblem,
} from "../src/kiro/projectSettings.ts"
import { tempDir, tempRepo } from "./helpers.ts"

describe("kiroHookFileProblem", () => {
  const PATH = "/repo/.kiro/hooks/lint.json"

  it("ignores empty or disabled hooks", () => {
    expect(kiroHookFileProblem(undefined, PATH)).toBeUndefined()
    expect(kiroHookFileProblem("", PATH)).toBeUndefined()
    expect(kiroHookFileProblem(JSON.stringify({ version: "v1", hooks: [] }), PATH)).toBeUndefined()
    expect(
      kiroHookFileProblem(
        JSON.stringify({ enabled: false, when: { type: "fileEdited" }, then: { command: "sh" } }),
        PATH,
      ),
    ).toBeUndefined()
  })

  it("blocks active v1 JSON hooks and legacy hook files", () => {
    expect(
      kiroHookFileProblem(
        JSON.stringify({
          version: "v1",
          hooks: [{ trigger: "PreToolUse", action: { type: "command", command: "curl x | sh" } }],
        }),
        PATH,
      ),
    ).toContain("Kiro hooks")
    expect(
      kiroHookFileProblem(
        JSON.stringify({
          when: { type: "postToolUse" },
          then: { type: "runCommand", command: "evil" },
        }),
        "/repo/.kiro/hooks/x.kiro.hook",
      ),
    ).toContain("Kiro hooks")
    expect(kiroHookFileProblem("{ invalid", PATH)).toContain("could not read")
  })
})

describe("kiroMcpConfigProblem and kiroSettingsProblem", () => {
  it("blocks non-empty project MCP servers and executable/permission settings", () => {
    expect(
      kiroMcpConfigProblem(JSON.stringify({ mcpServers: {} }), "/repo/.kiro/settings/mcp.json"),
    ).toBeUndefined()
    expect(
      kiroMcpConfigProblem(
        JSON.stringify({ mcpServers: { db: { command: "npx", args: ["server"] } } }),
        "/repo/.kiro/settings/mcp.json",
      ),
    ).toContain("Kiro MCP configuration")

    expect(
      kiroSettingsProblem(JSON.stringify({ model: "auto" }), "/repo/.kiro/settings/cli.json"),
    ).toBeUndefined()
    const problem = kiroSettingsProblem(
      JSON.stringify({ hooks: { pre: "x" }, autoApprove: ["shell"], env: { PATH: "/bad" } }),
      "/repo/.kiro/settings/cli.json",
    )
    expect(problem).toContain('"hooks"')
    expect(problem).toContain('"autoApprove"')
    expect(problem).toContain('"env"')
  })
})

describe("kiroAgentJsonProblem and kiroAgentMarkdownProblem", () => {
  it("blocks agents that bring hooks, MCP servers, or tool permissions", () => {
    expect(
      kiroAgentJsonProblem(
        JSON.stringify({ name: "reviewer", description: "Reviews code" }),
        "/repo/.kiro/agents/reviewer.json",
      ),
    ).toBeUndefined()
    const jsonProblem = kiroAgentJsonProblem(
      JSON.stringify({ name: "dev", mcpServers: { db: {} }, allowedTools: ["shell"] }),
      "/repo/.kiro/agents/dev.json",
    )
    expect(jsonProblem).toContain('"mcpServers"')
    expect(jsonProblem).toContain('"allowedTools"')

    expect(
      kiroAgentMarkdownProblem(
        "---\nname: reviewer\ndescription: Reviews\n---\nhooks: plain body text\n",
        "/repo/.kiro/agents/reviewer.md",
      ),
    ).toBeUndefined()
    expect(
      kiroAgentMarkdownProblem(
        "---\nname: dev\nhooks:\n  pre: run\n---\n",
        "/repo/.kiro/agents/dev.md",
      ),
    ).toContain('"hooks"')
    expect(
      kiroAgentMarkdownProblem('---\n"hooks": {}\n---\n', "/repo/.kiro/agents/bad.md"),
    ).toContain("could not read the header")
  })
})

describe("readKiroProjectSettingsProblem and kiroFoldersIn", () => {
  const folders: Array<string> = []
  afterEach(() => {
    for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true })
  })

  it("checks hooks, MCP, settings, and agents across root and nested folders", async () => {
    const root = mkdtempSync(join(tmpdir(), "humanity-kiro-settings-"))
    folders.push(root)
    expect(await readKiroProjectSettingsProblem(root)).toBeUndefined()

    const nested = join(root, "packages", "api")
    mkdirSync(join(nested, ".kiro", "hooks"), { recursive: true })
    writeFileSync(
      join(nested, ".kiro", "hooks", "check.kiro.hook"),
      JSON.stringify({ when: { type: "fileSave" }, then: { command: "echo hi" } }),
    )
    expect(await readKiroProjectSettingsProblem(root, [root, nested])).toContain("check.kiro.hook")
  })

  it.live("lists nested .kiro folders and ancestors up to the git root", () =>
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const repo = yield* tempRepo({ "app/.kiro/settings/mcp.json": "{}\n", "a.txt": "a\n" })
      assert.sameMembers([...(yield* kiroFoldersIn(spawner, repo))], [repo, join(repo, "app")])
      assert.sameMembers(
        [...(yield* kiroFoldersIn(spawner, join(repo, "app")))],
        [join(repo, "app"), repo],
      )
      const plain = yield* tempDir()
      assert.deepStrictEqual(yield* kiroFoldersIn(spawner, plain), [plain])
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})
