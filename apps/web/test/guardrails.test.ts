import { describe, expect, it } from "vitest"
import {
  DEFAULT_PROJECT_SETTINGS,
  type PermissionRule,
  type RepoConfigState,
} from "@humanity/contracts"
import { moveRule, parseCap } from "../src/features/settings/ProjectGuardrails.tsx"
import { repoConfigStatus, repoConfigSummary } from "../src/features/settings/ProjectRepoConfig.tsx"

const state = (patch: Partial<RepoConfigState>): RepoConfigState => ({
  path: "/repo/.humanity.json",
  found: true,
  config: {},
  error: null,
  hash: "abc",
  trusted: false,
  changedSinceTrust: false,
  effective: DEFAULT_PROJECT_SETTINGS,
  ...patch,
})

describe("spend caps", () => {
  it("reads dollars and token counts, and empty as no cap", () => {
    expect(parseCap("", "usd")).toBeNull()
    expect(parseCap("$12.345", "usd")).toBe(12.35)
    expect(parseCap("2m", "tokens")).toBe(2_000_000)
    expect(parseCap("250k", "tokens")).toBe(250_000)
    expect(parseCap("1,500", "tokens")).toBe(1500)
  })

  it("refuses zero, negatives and words", () => {
    expect(parseCap("0", "usd")).toBeUndefined()
    expect(parseCap("-5", "usd")).toBeUndefined()
    expect(parseCap("lots", "tokens")).toBeUndefined()
  })
})

describe("permission rules", () => {
  const rules: ReadonlyArray<PermissionRule> = [
    { action: "deny", kind: "command", pattern: "rm -rf*" },
    { action: "allow", kind: "command", pattern: "npm test*" },
    { action: "ask", kind: "mcp", pattern: "mcp__db__*" },
  ]

  it("moves a rule up or down, and not past either end", () => {
    expect(moveRule(rules, 2, -1).map((rule) => rule.pattern)).toEqual([
      "rm -rf*",
      "mcp__db__*",
      "npm test*",
    ])
    expect(moveRule(rules, 0, -1)).toBe(rules)
    expect(moveRule(rules, 2, 1)).toBe(rules)
  })
})

describe("repository config", () => {
  it("names its state for the review card", () => {
    expect(repoConfigStatus(state({ found: false })).label).toBe("No file")
    expect(repoConfigStatus(state({ error: "bad" })).label).toBe("Not valid")
    expect(repoConfigStatus(state({ trusted: true })).tone).toBe("ok")
    expect(repoConfigStatus(state({ changedSinceTrust: true })).label).toBe(
      "Changed since you trusted it",
    )
    expect(repoConfigStatus(state({})).label).toBe("Not trusted")
  })

  it("lists the settings it sets, leaving out empty lists", () => {
    expect(
      repoConfigSummary({
        branchPrefix: "team/",
        copyIgnoredFiles: [],
        sensitivePaths: ["vault/**", "*.sqlite"],
        draftPullRequests: true,
      }),
    ).toEqual([
      { key: "branchPrefix", value: "team/" },
      { key: "sensitivePaths", value: "vault/**, *.sqlite" },
      { key: "draftPullRequests", value: "yes" },
    ])
  })
})
