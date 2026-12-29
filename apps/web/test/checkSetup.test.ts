import { type CheckSuite, type DiscoveredCheck, MAX_CHECK_SUITES } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  buildCheckDrafts,
  isAlreadyConfigured,
  mergeSelectedChecks,
} from "@/features/settings/checkSetup"

const suggestion = (patch: Partial<DiscoveredCheck> = {}): DiscoveredCheck => ({
  name: "lint",
  category: "lint",
  scriptName: "lint",
  command: "npm run lint",
  workingFolder: ".",
  packageName: "demo",
  scriptBody: "eslint .",
  recommendedAutoRun: true,
  selectedByDefault: true,
  ...patch,
})

describe("automatic check setup merging", () => {
  it("preserves existing suites and creates no duplicates on repeated setup", () => {
    const existing: ReadonlyArray<CheckSuite> = [
      { name: "custom-lint", command: "npm run lint", autoRun: false },
    ]
    const discovered = [
      suggestion({ name: "lint", command: "npm run lint" }),
      suggestion({
        name: "typecheck",
        category: "typecheck",
        scriptName: "typecheck",
        command: "npm run typecheck",
      }),
      suggestion({
        name: "build",
        category: "build",
        scriptName: "build",
        command: "npm run build",
        recommendedAutoRun: false,
        selectedByDefault: false,
      }),
    ]

    expect(isAlreadyConfigured(discovered[0]!, existing)).toBe(true)
    expect(isAlreadyConfigured(discovered[1]!, existing)).toBe(false)

    const drafts = buildCheckDrafts(discovered, existing)
    expect(drafts[0]?.alreadyConfigured).toBe(true)
    expect(drafts[0]?.selected).toBe(false)
    expect(drafts[1]?.selected).toBe(true)
    expect(drafts[2]?.selected).toBe(false)

    const firstMerge = mergeSelectedChecks(existing, drafts)
    expect(firstMerge.error).toBeUndefined()
    expect(firstMerge.added).toBe(1)
    expect(firstMerge.merged).toEqual([
      { name: "custom-lint", command: "npm run lint", autoRun: false },
      { name: "typecheck", command: "npm run typecheck", autoRun: true },
    ])

    // Running discovery again against the merged suites adds zero duplicates.
    const secondDrafts = buildCheckDrafts(discovered, firstMerge.merged)
    const secondMerge = mergeSelectedChecks(firstMerge.merged, secondDrafts)
    expect(secondMerge.added).toBe(0)
    expect(secondMerge.merged).toEqual(firstMerge.merged)
  })

  it("supports editing names, commands and per-suite after-turn flags and validates input", () => {
    const drafts = buildCheckDrafts(
      [
        suggestion({
          name: "web:e2e",
          category: "e2e",
          scriptName: "test:e2e",
          command: "npm run test:e2e --workspace=@demo/web",
          workingFolder: "apps/web",
          recommendedAutoRun: false,
          selectedByDefault: false,
        }),
      ],
      [],
    )
    const edited = drafts.map((d) => ({
      ...d,
      selected: true,
      name: "e2e-web",
      command: "npm run test:e2e --workspace=@demo/web -- --headed",
      autoRun: false,
    }))
    const merged = mergeSelectedChecks([], edited)
    expect(merged.error).toBeUndefined()
    expect(merged.merged).toEqual([
      {
        name: "e2e-web",
        command: "npm run test:e2e --workspace=@demo/web -- --headed",
        autoRun: false,
      },
    ])

    const invalid = mergeSelectedChecks(
      [],
      drafts.map((d) => ({ ...d, selected: true, name: "bad name!" })),
    )
    expect(invalid.error).toContain("bad name!")
  })

  it("respects MAX_CHECK_SUITES when adding discovered checks", () => {
    const existing: ReadonlyArray<CheckSuite> = Array.from(
      { length: MAX_CHECK_SUITES - 1 },
      (_, i) => ({
        name: `suite-${i + 1}`,
        command: `npm run s${i + 1}`,
        autoRun: true,
      }),
    )
    const drafts = buildCheckDrafts(
      [
        suggestion({ name: "lint", command: "npm run lint" }),
        suggestion({ name: "test", category: "test", scriptName: "test", command: "npm run test" }),
      ],
      existing,
    )
    const result = mergeSelectedChecks(existing, drafts)
    expect(result.merged).toHaveLength(MAX_CHECK_SUITES)
    expect(result.added).toBe(1)
  })
})
