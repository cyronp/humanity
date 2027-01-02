import { DEFAULT_PROJECT_SETTINGS, type Extensions, type Preset } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { slashOptions } from "@/features/chat/composerKeys"
import { choicesOf, missingFrom, presetContents, startingPreset } from "@/features/presets/presets"
import { project } from "./screenshots/fixtures"

const preset = (name: string, more: Partial<Preset> = {}): Preset => ({
  id: name.toLowerCase(),
  name,
  icon: "shapes",
  description: "",
  skills: [],
  mcpServers: [],
  instructions: "",
  updatedAt: "2027-01-01T00:00:00Z",
  ...more,
})

const roblox = preset("Roblox", {
  description: "Luau games",
  skills: [
    { name: "luau", use: "first" },
    { name: "gone", use: "optional" },
  ],
  mcpServers: ["studio"],
})
const ui = preset("UI/UX")

const extensions = (skills: ReadonlyArray<object>, servers: ReadonlyArray<object>) =>
  ({ skills, mcpServers: servers }) as unknown as Extensions

describe("presets", () => {
  it("say what they hold", () => {
    expect(presetContents(roblox)).toBe("2 skills, 1 MCP server")
    expect(presetContents(ui)).toBe("Instructions only")
  })

  it("offer the skills of every project, and only Humanity's servers", () => {
    const choices = choicesOf(
      [
        {
          place: undefined,
          extensions: extensions(
            [{ name: "luau", description: "Writes Luau.", source: "user" }],
            [
              { name: "studio", source: "humanity", enabled: false },
              { name: "theirs", source: "project", enabled: true },
            ],
          ),
        },
        {
          place: "game",
          extensions: extensions(
            [
              { name: "luau", description: "Writes Luau.", source: "user" },
              { name: "build", description: "Builds it.", source: "project" },
            ],
            [{ name: "studio", source: "humanity", enabled: false }],
          ),
        },
      ],
      { complete: true, failed: false },
    )
    expect(choices.skills).toEqual([
      { name: "build", detail: "Only in game. Builds it." },
      { name: "luau", detail: "Writes Luau." },
    ])
    expect(choices.servers.map((server) => server.name)).toEqual(["studio"])
    expect(missingFrom(roblox, choices)).toEqual(["gone"])
    expect(missingFrom(roblox, { ...choices, complete: false })).toEqual([])
  })

  it("start with the project's own unless the human picks another or none", () => {
    const own = project({
      id: "p",
      name: "game",
      settings: { ...DEFAULT_PROJECT_SETTINGS, defaultPresetId: "roblox" },
    })
    const all = [roblox, ui]
    expect(startingPreset(all, undefined, own)).toBe(roblox)
    expect(startingPreset(all, "ui/ux", own)).toBe(ui)
    expect(startingPreset(all, null, own)).toBeUndefined()
    expect(startingPreset([ui], undefined, own)).toBeUndefined()
  })

  it("are all offered under /preset, and each under its name", () => {
    const names = (query: string) =>
      slashOptions([], [], query, [ui, roblox]).flatMap((option) =>
        option.type === "preset" ? [option.preset.name] : [],
      )
    expect(names("preset")).toEqual(["Roblox", "UI/UX"])
    expect(names("rob")).toEqual(["Roblox"])
    expect(names("deploy")).toEqual([])
  })
})
