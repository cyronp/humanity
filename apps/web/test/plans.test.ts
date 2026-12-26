import {
  type Approval,
  type PendingConfirmation,
  PLAN_TOOL,
  type ToolCall,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  planRequest,
  plansIn,
  planState,
  shownPlan,
  waitingPlan,
} from "../src/features/plans/plans.ts"
import { confirmationApproval, message, toolTurn, userText } from "./screenshots/fixtures.ts"

const S = "thread-1"

const plan = (title: string) => ({ title, body: "1. Read it.\n2. Change it." })

const asked = (
  id: string,
  title: string,
  answer: Partial<PendingConfirmation> = {},
): PendingConfirmation => {
  const { body } = plan(title)
  const approval = confirmationApproval({
    id,
    sessionId: S,
    toolUseId: id,
    toolName: PLAN_TOOL,
    input: { title, plan: body },
  })
  if (approval._tag !== "confirmation") throw new Error("a confirmation was expected")
  return { ...approval.confirmation, ...answer }
}

const byToolUse = (...confirmations: ReadonlyArray<PendingConfirmation>) =>
  new Map<string, Approval>(
    confirmations.map((confirmation) => [
      confirmation.toolUseId,
      { _tag: "confirmation", confirmation },
    ]),
  )

const call = (status: ToolCall["status"]): ToolCall | undefined =>
  toolTurn(S, [{ id: "p1", name: PLAN_TOOL, input: {}, status }], 1).toolCalls[0]

describe("what became of a plan", () => {
  it("follows the answer it got", () => {
    expect(planState(asked("p1", "A"), undefined, true)).toBe("waiting")
    expect(planState(asked("p1", "A", { status: "allowed" }), undefined, true)).toBe("accepted")
    expect(planState(asked("p1", "A", { status: "denied" }), undefined, true)).toBe("kept")
    expect(
      planState(asked("p1", "A", { status: "denied", comment: "Smaller." }), undefined, true),
    ).toBe("changes")
    expect(planState(asked("p1", "A", { status: "expired" }), undefined, false)).toBe("undecided")
  })

  it("follows the call when the request is not at hand", () => {
    expect(planState(undefined, call("succeeded"), false)).toBe("accepted")
    expect(planState(undefined, call("denied"), false)).toBe("kept")
    expect(planState(undefined, call("running"), true)).toBe("waiting")
    expect(planState(undefined, call("running"), false)).toBe("undecided")
    expect(planState(undefined, undefined, false)).toBe("undecided")
  })
})

describe("the request behind a plan", () => {
  it("is the one with its id, else the last one with the same words", () => {
    const first = asked("c1", "Pick dates", { status: "denied" })
    const second = asked("c2", "Pick dates")
    const approvals = byToolUse(first, second, asked("c3", "Something else"))
    expect(planRequest("c1", plan("Pick dates"), approvals)).toBe(first)
    expect(planRequest("item_7", plan("Pick dates"), approvals)).toBe(second)
    expect(planRequest("item_7", plan("Not asked"), approvals)).toBeUndefined()
  })

  it("waits only while nobody answered it, and other requests are no plans", () => {
    const command = confirmationApproval({
      id: "x1",
      sessionId: S,
      toolUseId: "x1",
      toolName: "Bash",
      input: { command: "npm test" },
    })
    const answered = byToolUse(asked("c1", "A", { status: "allowed" }))
    expect(waitingPlan([command, ...answered.values()])).toBeUndefined()
    const waiting = asked("c2", "B")
    expect(waitingPlan([command, ...byToolUse(waiting).values()])).toEqual({
      confirmation: waiting,
      plan: plan("B"),
    })
  })
})

describe("plans in the chat", () => {
  const { messages } = toolTurn(
    S,
    [
      { id: "t1", name: "Read", input: { file_path: "a.ts" } },
      { id: "item_1", name: PLAN_TOOL, input: { title: "Pick dates", plan: plan("").body } },
      { id: "item_2", name: PLAN_TOOL, input: { title: "Pick dates", plan: plan("").body } },
    ],
    1,
  )
  const bySubagent = message(
    S,
    {
      _tag: "assistant",
      blocks: [
        {
          _tag: "tool_use",
          toolUseId: "sub",
          toolName: PLAN_TOOL,
          input: { title: "Its own", plan: "Not for the human." },
        },
      ],
      parentToolUseId: "t9",
    },
    3,
  )
  const plans = plansIn([userText(S, "Plan it", 0), ...messages, bySubagent])

  it("are the ones the agent itself proposed, in order", () => {
    expect(plans.map((each) => each.toolUseId)).toEqual(["item_1", "item_2"])
  })

  it("are found for a request by id, else by their words", () => {
    expect(shownPlan(plans, asked("item_1", "Pick dates"))?.toolUseId).toBe("item_1")
    expect(shownPlan(plans, asked("c9", "Pick dates"))?.toolUseId).toBe("item_2")
    expect(shownPlan(plans, asked("c9", "Another"))).toBeUndefined()
  })
})
