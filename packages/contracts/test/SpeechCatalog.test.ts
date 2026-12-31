import { describe, expect, it } from "vitest"
import {
  memoriesFromMarkdown,
  normalizedCommand,
  recommendVoiceModels,
  usageModelKey,
  VOICE_CATALOG_MODELS,
  withoutGoalSignal,
} from "../src/index.ts"

describe("voice model recommendations", () => {
  it("picks recommended, faster, and accurate models for English", () => {
    const roles = recommendVoiceModels(VOICE_CATALOG_MODELS, ["en"], "accelerated")
    const values = [...roles.values()]
    expect(values).toContain("recommended")
    expect(roles.size).toBeGreaterThanOrEqual(2)
  })

  it("picks recommendations for multilingual languages like Portuguese and Spanish", () => {
    const ptRoles = recommendVoiceModels(VOICE_CATALOG_MODELS, ["pt"], "accelerated")
    const esRoles = recommendVoiceModels(VOICE_CATALOG_MODELS, ["es"], "cpu")
    expect([...ptRoles.values()]).toContain("recommended")
    expect([...esRoles.values()]).toContain("recommended")
  })
})

describe("ReDoS-safe domain helpers", () => {
  it("strips goal signals including preceding blank lines linearly", () => {
    expect(withoutGoalSignal("The export is clamped.\n\n**GOAL_CONTINUE**")).toBe(
      "The export is clamped.",
    )
    const manyNewlines = "\n".repeat(20_000) + "still running"
    expect(withoutGoalSignal(manyNewlines)).toBe(manyNewlines)
  })

  it("normalizes shell commands linearly even with many spaces", () => {
    expect(normalizedCommand("cd /tmp && npm test 2>&1 | tail -n 20")).toBe("npm test")
    const spaces = "echo " + " ".repeat(20_000) + "ok"
    expect(normalizedCommand(spaces)).toBe("echo ok")
  })

  it("strips bracketed model suffixes linearly", () => {
    expect(usageModelKey("claude-sonnet-4-5[1m]")).toBe("claude-sonnet-4-5")
    const brackets = "[".repeat(20_000)
    expect(usageModelKey(brackets)).toBe(brackets)
  })

  it("parses markdown memories linearly even with pathological spacing", () => {
    const parsed = memoriesFromMarkdown("## Conventions\n- Use npm only\n  - Why: repo policy\n")
    expect(parsed).toEqual([
      { category: "convention", statement: "Use npm only", rationale: "repo policy" },
    ])
    const hostile = "* " + " ".repeat(20_000) + "\n * why:" + " ".repeat(20_000)
    expect(memoriesFromMarkdown(hostile).length).toBeLessThanOrEqual(1)
  })
})
