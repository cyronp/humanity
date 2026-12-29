import { DEFAULT_WORKFLOW_PREFERENCES } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { matchSettings } from "@/features/settings/settings"
import { WORKFLOW_GROUPS } from "@/features/workflow/tools"
import { hiddenSections } from "@/features/workflow/useWorkflow"

const tools = WORKFLOW_GROUPS.flatMap((group) => group.tools)

describe("workflow tools", () => {
  it("offers a switch for every tool, once", () => {
    expect(tools.map(({ tool }) => tool).toSorted()).toEqual(
      Object.keys(DEFAULT_WORKFLOW_PREFERENCES).toSorted(),
    )
  })

  it("hides the settings page of a tool that is off", () => {
    expect([...hiddenSections({ memory: false, outcomes: false, library: false })]).toEqual([
      "memory",
      "outcomes",
      "templates",
    ])
    expect([...hiddenSections({ memory: true, outcomes: false, library: true })]).toEqual([
      "outcomes",
    ])
    expect(hiddenSections({ memory: true, outcomes: true, library: true }).size).toBe(0)
  })

  it("lets the settings search find each tool's switch", () => {
    for (const { label } of tools) {
      expect(matchSettings(label).get("workflow")).toContain(label)
    }
  })
})
