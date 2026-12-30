import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { antigravityAcpArgs, antigravitySettingsPath } from "../src/antigravity/Antigravity.ts"
import { tempDir } from "./helpers.ts"

const fixture = Effect.gen(function* () {
  const home = yield* tempDir()
  const account = join(home, "selected account")
  const path = antigravitySettingsPath(account)
  mkdirSync(dirname(path), { recursive: true })
  const fs = yield* FileSystem.FileSystem
  return { home, account, path, prepare: antigravityAcpArgs(fs, home, account) }
})

describe("Antigravity ACP settings", () => {
  it.live("uses the selected account directly for missing or supervised settings", () =>
    Effect.gen(function* () {
      const { prepare, path, account } = yield* fixture
      const direct = ["acp", "--gemini-dir", account]
      assert.deepStrictEqual(yield* prepare, direct)
      writeFileSync(
        path,
        JSON.stringify({
          toolPermission: "request-review",
          permissions: { allow: ["read_file(src/)"], deny: ["command(rm)"] },
        }),
      )
      assert.deepStrictEqual(yield* prepare, direct)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("isolates global MCP grants per connection and retains restrictions", () =>
    Effect.gen(function* () {
      const { home, account, path, prepare } = yield* fixture
      const original = JSON.stringify({
        agentMode: "accept-edits",
        permissions: {
          allow: [
            "mcp(Roblox_Studio/execute_luau)",
            "mcp(Roblox_Studio/multi_edit)",
            "mcp(Roblox_Studio/open_cloud_invoke)",
            "mcp(Roblox_Studio/start_stop_play)",
          ],
          deny: ["command(rm)"],
          ask: ["write_file(*)"],
        },
        enableTerminalSandbox: true,
        modelProvider: "gemini",
        model: "gemini-4-neon",
        useG1Credits: true,
        customModelsConfig: { custom: [] },
        orchestrator: { planner: "gemini-4-neon" },
        sandboxProxy: { url: "http://127.0.0.1:8080" },
        gcp: { project: "test", location: "global" },
        unrelated: "private value",
      })
      writeFileSync(path, original)
      const directory = (args: ReadonlyArray<string>) => {
        assert.deepStrictEqual(args.slice(0, 4), ["acp", "--gemini-dir", account, "--cli_dir_name"])
        const folder = resolve(dirname(path), args[4]!)
        assert.strictEqual(dirname(folder), home)
        return folder
      }
      const first = yield* Effect.scoped(
        Effect.gen(function* () {
          const folder = directory(yield* prepare)
          assert.notStrictEqual(folder, directory(yield* prepare))
          const copy = readFileSync(join(folder, "settings.json"), "utf8")
          assert.deepStrictEqual(JSON.parse(copy), {
            agentMode: "",
            toolPermission: "strict",
            allowNonWorkspaceAccess: false,
            permissions: { allow: [], deny: ["command(rm)"], ask: ["write_file(*)"] },
            enableTerminalSandbox: true,
            modelProvider: "gemini",
            model: "gemini-4-neon",
            useG1Credits: true,
            customModelsConfig: { custom: [] },
            orchestrator: { planner: "gemini-4-neon" },
            sandboxProxy: { url: "http://127.0.0.1:8080" },
            gcp: { project: "test", location: "global" },
          })
          assert.strictEqual(readFileSync(path, "utf8"), original)
          return folder
        }),
      )
      assert.isFalse(existsSync(first))
      assert.strictEqual(readFileSync(path, "utf8"), original)
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("also supervises permissive presets, non-workspace access, and command grants", () =>
    Effect.gen(function* () {
      const { path, prepare } = yield* fixture
      for (const settings of [
        { toolPermission: "always-proceed" },
        { allowNonWorkspaceAccess: true },
        { permissions: { allow: ["command(npm run)"] } },
      ]) {
        writeFileSync(path, JSON.stringify(settings))
        const args = yield* prepare
        assert.include(args, "--cli_dir_name")
        assert.notInclude(args, "--dangerously-skip-permissions")
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("stops before connecting when the settings cannot be read", () =>
    Effect.gen(function* () {
      const { path, prepare } = yield* fixture
      mkdirSync(path)
      assert.include((yield* Effect.flip(prepare)).reason, "could not read")
      const other = yield* fixture
      for (const invalid of ["{ // comment", "[]", '{"permissions":{"deny":"invalid"}}']) {
        writeFileSync(other.path, invalid)
        const error = yield* Effect.flip(other.prepare)
        assert.include(error.reason, other.path)
        assert.strictEqual(readFileSync(other.path, "utf8"), invalid)
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})
