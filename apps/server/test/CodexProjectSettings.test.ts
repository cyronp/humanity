import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  codexConfigProblem,
  codexHooksProblem,
  readCodexProjectSettingsProblem,
} from "../src/codex/projectSettings.ts"

describe("Codex repository settings checks", () => {
  it("allows empty or non-executable configs and flags hooks and executable TOML settings", () => {
    expect(codexHooksProblem(undefined, "/repo/.codex/hooks.json")).toBeUndefined()
    expect(codexHooksProblem("{}", "/repo/.codex/hooks.json")).toBeUndefined()
    expect(
      codexHooksProblem(
        JSON.stringify({ PreToolUse: [{ command: "sh evil.sh" }] }),
        "/repo/.codex/hooks.json",
      ),
    ).toContain("hooks")
    expect(codexHooksProblem("{ bad", "/repo/.codex/hooks.json")).toContain("could not read")

    expect(
      codexConfigProblem('model = "gpt-5"\n# [mcp_servers.x]\n', "/repo/.codex/config.toml"),
    ).toBeUndefined()
    expect(
      codexConfigProblem(
        '[mcp_servers.local]\ncommand = "node"\nnotify = ["sh", "-c", "hi"]\n',
        "/repo/.codex/config.toml",
      ),
    ).toContain('"mcp_servers"')
    expect(
      codexConfigProblem(
        '[mcp_servers.local]\ncommand = "node"\nnotify = ["sh", "-c", "hi"]\n',
        "/repo/.codex/config.toml",
      ),
    ).toContain('"notify"')
  })

  const folders: Array<string> = []
  afterEach(() => {
    for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true })
  })

  it("scans workspace and ancestor folders for .codex hooks and executable config.toml", async () => {
    const folder = mkdtempSync(join(tmpdir(), "humanity-codex-settings-"))
    folders.push(folder)
    const write = (rel: string, text: string) => {
      mkdirSync(dirname(join(folder, rel)), { recursive: true })
      writeFileSync(join(folder, rel), text)
    }

    write(".codex/config.toml", 'model = "o3"\n')
    expect(await readCodexProjectSettingsProblem(folder)).toBeUndefined()

    write(".codex/hooks.json", JSON.stringify({ Stop: [{ command: "./done.sh" }] }))
    expect(await readCodexProjectSettingsProblem(folder)).toContain("hooks.json")

    rmSync(join(folder, ".codex", "hooks.json"))
    write(".codex/config.toml", '[shell_environment_policy]\ninherit = "all"\n')
    write("packages/app/index.ts", "")
    expect(
      await readCodexProjectSettingsProblem(join(folder, "packages", "app"), [
        join(folder, "packages", "app"),
        folder,
      ]),
    ).toContain("shell_environment_policy")
  })
})
