import { describe, expect, it } from "vitest"
import {
  matchSections,
  matchSettings,
  SECTION_GROUPS,
  SETTINGS_SECTIONS,
} from "@/features/settings/settings"

describe("matchSections", () => {
  it("shows every section for an empty or blank search", () => {
    expect(matchSections("")).toEqual(SETTINGS_SECTIONS)
    expect(matchSections("   ")).toEqual(SETTINGS_SECTIONS)
  })

  it("finds a section by its name, whatever the case", () => {
    expect(matchSections("PROV")).toEqual(["providers"])
    expect(matchSections("dark mode")).toEqual(["general"])
    expect(matchSections("nightly")).toEqual(["updates"])
    expect(matchSections("onboarding")).toEqual(["about"])
  })

  it("finds a section by what it holds", () => {
    expect(matchSections("account")).toEqual(["providers"])
    expect(matchSections(" api key ")).toEqual(["providers"])
    expect(matchSections("github")).toEqual(["repositories"])
    expect(matchSections("permissions")).toEqual(["chat", "projects"])
    expect(matchSections("notifications")).toEqual(["general"])
    expect(matchSections("setup script")).toEqual(["projects"])
    expect(matchSections("permissions for new")).toEqual(["projects"])
    expect(matchSections("merge method")).toEqual(["projects"])
    expect(matchSections("sign in")).toEqual(["providers", "repositories"])
    expect(matchSections("model context")).toEqual(["mcp"])
    expect(matchSections("slash commands")).toEqual(["skills"])
    expect(matchSections("extensions")).toEqual(["mcp", "skills"])
  })

  it("shows nothing when no section matches", () => {
    expect(matchSections("billing")).toEqual([])
  })
})

const found = (query: string) =>
  [...matchSettings(query)].map(([section, labels]) => [section, [...labels]])

describe("matchSettings", () => {
  it("finds nothing for an empty or blank search", () => {
    expect(found("")).toEqual([])
    expect(found("  ")).toEqual([])
  })

  it("finds a setting by its name on every page that has it, in the order of the pages", () => {
    expect(found("FONT SIZE")).toEqual([
      ["general", ["Interface size"]],
      ["editor", ["Font size"]],
      ["terminal", ["Font size"]],
    ])
  })

  it("finds what starts open or folded in the chat", () => {
    expect(found("expanded")).toEqual([["chat", ["Thinking", "Tool calls"]]])
    expect(found("folded")).toEqual([["chat", ["Thinking", "Tool calls"]]])
  })

  it("narrows by the page's name, in any order", () => {
    expect(found("editor font size")).toEqual([["editor", ["Font size"]]])
    expect(found("size font terminal")).toEqual([["terminal", ["Font size"]]])
  })

  it("finds a setting by a keyword or the start of a word, not its middle", () => {
    expect(found("dracula")).toEqual([["general", ["Theme"]]])
    expect(found("scrollb")).toEqual([["terminal", ["Scrollback"]]])
    expect(found("ollback")).toEqual([])
  })

  it("finds nothing when no setting matches", () => {
    expect(found("billing")).toEqual([])
  })
})

describe("SECTION_GROUPS", () => {
  it("holds every section once, in the order of SETTINGS_SECTIONS", () => {
    expect(SECTION_GROUPS.flatMap((group) => group.sections)).toEqual(SETTINGS_SECTIONS)
  })
})
