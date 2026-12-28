import { describe, expect, it } from "vitest"
import { PLAN_TITLE_LIMIT, planIn, planText, readPlan } from "../src/domain/Plan.ts"
import { PLAN_TOOL } from "../src/domain/Policy.ts"

describe("readPlan", () => {
  it("takes the title it was given", () => {
    expect(readPlan("1. Add the picker\n2. Test it", "Let reports pick dates")).toEqual({
      title: "Let reports pick dates",
      body: "1. Add the picker\n2. Test it",
    })
  })

  it("does not say the title twice when the plan opens with it", () => {
    expect(
      readPlan("# Let reports pick dates\n\nAdd the picker.", "Let reports pick dates"),
    ).toEqual({ title: "Let reports pick dates", body: "Add the picker." })
  })

  it("drops a heading that only says plan", () => {
    expect(readPlan("## Implementation plan\n\nAdd the picker.", "Pick dates").body).toBe(
      "Add the picker.",
    )
  })

  it("keeps a first heading that says something else", () => {
    expect(readPlan("## Why\n\nReports are slow.", "Pick dates").body).toBe(
      "## Why\n\nReports are slow.",
    )
  })

  it("finds a title in the plan when none was given", () => {
    expect(readPlan("# Plan: move the parser\n\nFirst this.")).toEqual({
      title: "move the parser",
      body: "First this.",
    })
    expect(readPlan("# Plan\n\n## Steps\n\n1. **Move** the parser").title).toBe("Move the parser")
    expect(readPlan("- Move `parse.ts`\n- Test it").title).toBe("Move parse.ts")
  })

  it("leaves out the hashes that close a heading", () => {
    expect(readPlan("## Pick dates ##\n\nAdd the picker.")).toEqual({
      title: "Pick dates",
      body: "Add the picker.",
    })
    expect(readPlan("# Use C# here\n\nPort it.").title).toBe("Use C# here")
    expect(readPlan("#Pick dates").title).toBe("#Pick dates")
  })

  it("reads a long run of spaces or hashes at once", () => {
    const started = performance.now()
    for (const run of [" ", "#", "# "]) readPlan(`# a${run.repeat(200_000)}b`)
    expect(performance.now() - started).toBeLessThan(1_000)
  })

  it("cuts a title that goes on and always has one", () => {
    expect(readPlan("Do it.", "x".repeat(400)).title).toHaveLength(PLAN_TITLE_LIMIT)
    expect(readPlan("# Plan").title).toBe("Plan")
    expect(readPlan("# Plan").body).toBe("# Plan")
  })
})

describe("planIn", () => {
  it("reads a plan from Humanity's tool and from Claude Code's own", () => {
    expect(planIn(PLAN_TOOL, { title: "Pick dates", plan: "Add the picker." })).toEqual({
      title: "Pick dates",
      body: "Add the picker.",
    })
    expect(planIn("ExitPlanMode", { plan: "# Pick dates\n\nAdd the picker." })?.title).toBe(
      "Pick dates",
    )
  })

  it("finds none in other tools or without text", () => {
    expect(planIn("Bash", { plan: "Add the picker." })).toBeUndefined()
    expect(planIn("mcp__other__propose_plan", { plan: "Add the picker." })).toBeUndefined()
    expect(planIn(PLAN_TOOL, { title: "Pick dates", plan: "  " })).toBeUndefined()
    expect(planIn(PLAN_TOOL, null)).toBeUndefined()
  })

  it("puts the title back when it is copied", () => {
    expect(planText({ title: "Pick dates", body: "Add the picker." })).toBe(
      "# Pick dates\n\nAdd the picker.",
    )
  })
})
