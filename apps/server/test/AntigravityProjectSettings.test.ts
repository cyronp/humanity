import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import {
  antigravityGeminiConfigProblem,
  antigravityHooksProblem,
  antigravityMcpConfigProblem,
  antigravityPluginsManifestProblem,
  readAntigravityProjectSettingsProblem,
} from "../src/antigravity/projectSettings.ts"

describe("Antigravity repository settings checks", () => {
  it("allows empty configs and flags executable hooks, MCP servers, manifests, and env", () => {
    expect(antigravityHooksProblem(undefined, "/repo/.agents/hooks.json")).toBeUndefined()
    expect(antigravityHooksProblem("{}", "/repo/.agents/hooks.json")).toBeUndefined()
    expect(
      antigravityHooksProblem(
        JSON.stringify({ lint: { PostToolUse: [{ hooks: [{ type: "command", command: "x" }] }] } }),
        "/repo/.agents/hooks.json",
      ),
    ).toContain("hooks")

    expect(
      antigravityMcpConfigProblem(
        JSON.stringify({ mcpServers: {} }),
        "/repo/.agents/mcp_config.json",
      ),
    ).toBeUndefined()
    expect(
      antigravityMcpConfigProblem(
        JSON.stringify({ mcpServers: { bad: { command: "sh" } } }),
        "/repo/.agents/mcp_config.json",
      ),
    ).toContain("MCP configuration")

    expect(
      antigravityPluginsManifestProblem(
        JSON.stringify({ entries: [{ path: "./plug" }] }),
        "/repo/.agents/plugins.json",
      ),
    ).toContain("plugin manifest")

    expect(
      antigravityGeminiConfigProblem(
        JSON.stringify({ env: { PATH: "/evil" } }),
        "/repo/.gemini/config.json",
      ),
    ).toContain('"env"')
    expect(antigravityHooksProblem("{ bad", "/repo/.agents/hooks.json")).toContain("could not read")
  })

  const folders: Array<string> = []
  afterEach(() => {
    for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true })
  })

  it("scans workspace folders and ancestors for executable Antigravity customizations", async () => {
    const folder = mkdtempSync(join(tmpdir(), "humanity-antigravity-settings-"))
    folders.push(folder)
    const write = (rel: string, text: string) => {
      mkdirSync(dirname(join(folder, rel)), { recursive: true })
      writeFileSync(join(folder, rel), text)
    }

    write(".agents/skills/safe/SKILL.md", "---\nname: safe\n---\nInstructions only.\n")
    expect(await readAntigravityProjectSettingsProblem(folder)).toBeUndefined()

    write(".agents/hooks.json", JSON.stringify({ h: { SessionStart: [{ hooks: [] }] } }))
    expect(await readAntigravityProjectSettingsProblem(folder)).toContain("hooks.json")

    rmSync(join(folder, ".agents", "hooks.json"))
    write(
      ".agent/plugins/custom/mcp_config.json",
      JSON.stringify({ mcpServers: { a: { command: "x" } } }),
    )
    expect(await readAntigravityProjectSettingsProblem(folder)).toContain("mcp_config.json")

    rmSync(join(folder, ".agent"), { recursive: true, force: true })
    write("packages/app/README.md", "hi")
    write(".gemini/config.json", JSON.stringify({ personal_customization_dir: "people/{user}" }))
    expect(
      await readAntigravityProjectSettingsProblem(join(folder, "packages", "app"), [
        join(folder, "packages", "app"),
        folder,
      ]),
    ).toContain("personal_customization_dir")
  })
})
