import {
  type Approval,
  type Autonomy,
  type PendingConfirmation,
  PLAN_TOOL,
  type Session,
  type SessionEvent,
} from "@humanity/contracts"
import {
  assistantText,
  at,
  confirmationApproval,
  type Scenario,
  session,
  snapshot,
  type ToolStep,
  toolTurn,
  turnResult,
  userText,
} from "../fixtures.ts"
import { pushedStream, stream, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { ACME, backgroundThreads, projects } from "./world.ts"

const TITLE = "Let the reports page pick its dates"

const SHORT = `The page always shows the last 30 days. It gets a range picker, and the range moves into the URL so a link keeps it.

1. Read \`from\` and \`to\` from the search params in \`src/reports/range.ts\`, and clamp them to 90 days.
2. Add the picker to \`src/pages/Reports.tsx\`, with 7, 30 and 90 days as shortcuts.
3. Pass the range to \`/api/reports\`, which already takes one.
4. Cover the clamp and a broken link in \`range.test.ts\`, then run the checks.

Old links without a range keep showing 30 days.`

const LONG = `The page always shows the last 30 days. It gets a range picker, and the range moves into the URL so a link keeps it.

## Steps

1. **Read the range from the URL.** \`src/reports/range.ts\` gets \`rangeFrom(search)\`, which reads \`from\` and \`to\`, falls back to 30 days, and clamps the span to 90.
2. **Send it to the server.** \`fetchReports\` passes the range on. \`/api/reports\` already takes one, but it trusts it: it gets the same clamp.
3. **Add the picker.** \`src/pages/Reports.tsx\` shows it next to the title, with 7, 30 and 90 days as shortcuts and a calendar behind "Custom".
4. **Keep the chart honest.** Days without data show as zero instead of closing the gap.

## Files

| File | What changes |
| --- | --- |
| \`src/reports/range.ts\` | New: reading, clamping and formatting a range |
| \`src/pages/Reports.tsx\` | The picker, and the range in the query |
| \`src/server/routes/reports.ts\` | The same clamp on the server |
| \`src/reports/chart.ts\` | Fills the empty days |

## How I'll check it

- Unit tests for the clamp, a broken link and a range the wrong way around.
- One test of the page that changes the range and reads the request.
- \`npm run lint\`, \`npm run typecheck\` and \`npm test\`.

\`\`\`ts
export const rangeFrom = (search: URLSearchParams): Range => {
  const days = Number(search.get("days") ?? 30)
  return clampRange(Number.isFinite(days) ? days : 30)
}
\`\`\`

## What could go wrong

- Dashboards that embed the page with \`?period=month\` would lose their period. I keep reading it and turn it into a range.
- The cache key has no range in it today, so the first request after the change is slower.`

const thread = (overrides: Partial<Pick<Session, "autonomy" | "afterPlan" | "status">> = {}) =>
  session({
    id: "s-plan",
    projectId: ACME,
    title: "Let people pick the report's dates",
    branch: "humanity/3f1b-report-dates",
    inWorktree: true,
    worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-plan",
    autonomy: "plan",
    afterPlan: "auto",
    status: "waiting_for_human",
    updatedAt: at(-1),
    ...overrides,
  })

const LOOKED: ReadonlyArray<ToolStep> = [
  {
    id: "t1",
    name: "Grep",
    input: { pattern: "fetchReports", path: "src" },
    output: "src/pages/Reports.tsx\nsrc/server/routes/reports.ts",
  },
  { id: "t2", name: "Read", input: { file_path: "src/pages/Reports.tsx" }, output: "…" },
  { id: "t3", name: "Read", input: { file_path: "src/server/routes/reports.ts" }, output: "…" },
]

const proposal = (id: string, plan: string, step: Partial<ToolStep> = {}): ToolStep => ({
  id,
  name: PLAN_TOOL,
  input: { title: TITLE, plan },
  status: "running",
  ...step,
})

const request = (
  id: string,
  toolUseId: string,
  plan: string,
  answer: Partial<PendingConfirmation> = {},
): Approval => {
  const approval = confirmationApproval({
    id,
    sessionId: "s-plan",
    toolUseId,
    toolName: PLAN_TOOL,
    input: { title: TITLE, plan },
  })
  return approval._tag === "confirmation"
    ? { ...approval, confirmation: { ...approval.confirmation, ...answer } }
    : approval
}

const ASK = userText(
  "s-plan",
  "The reports page only shows the last 30 days. Let people pick the dates, and keep the choice in the link.",
  -6,
)

const waiting = (plan: string, earlier = false): SessionEvent => {
  const { messages, toolCalls } = toolTurn(
    "s-plan",
    [
      ...LOOKED,
      ...(earlier ? [proposal("p0", SHORT, { status: "denied", output: "Changes asked." })] : []),
      proposal("p1", plan),
    ],
    -5,
  )
  return snapshot({
    session: thread(),
    messages: [ASK, ...messages],
    toolCalls,
    approvals: [
      ...(earlier
        ? [
            request("c0", "p0", SHORT, {
              status: "denied",
              comment: "Do the clamp on the server too, and tell me what happens to old links.",
              decidedAt: at(-2),
            }),
          ]
        : []),
      request("c1", "p1", plan),
    ],
    contextUsed: 42_000,
  })
}

const scenario = (plan: string, earlier = false): Scenario => {
  const events = pushedStream(() => waiting(plan, earlier))
  const asked = request("c1", "p1", plan)
  return {
    path: "/projects/p-acme/sessions/s-plan",
    handlers: {
      ...baseHandlers({ projects, sessions: [thread(), ...backgroundThreads], views: {} }),
      "Sessions.subscribe": events.handler,
      "Approvals.watchPending": () => stream([asked]),
      "Approvals.decideConfirmation": (answer: {
        readonly decision: "allow" | "deny"
        readonly comment?: string
        readonly startIn?: Autonomy
      }) => {
        const { comment, decision, startIn } = answer
        const status = decision === "allow" ? "allowed" : "denied"
        const decided = request("c1", "p1", plan, {
          status,
          decidedAt: at(0),
          ...(comment === undefined ? {} : { comment }),
        })
        events.push({ _tag: "ApprovalResolved", approval: decided })
        events.push({
          _tag: "SessionUpdated",
          session: thread({
            status: "running",
            ...(decision === "allow" && startIn !== undefined ? { autonomy: startIn } : {}),
          }),
        })
        return value(decided._tag === "confirmation" ? decided.confirmation : undefined)
      },
    },
  }
}

const arriving = (plan: string): Scenario => {
  const idle = thread({ status: "idle" })
  const running = thread({ status: "running" })
  const first = [
    userText("s-plan", "How does the reports page get its data?", -40),
    assistantText(
      "s-plan",
      "It calls `fetchReports`, which asks `/api/reports` for the last 30 days. The page has no way to change that range.",
      -39,
    ),
    turnResult("s-plan", -39, 21_000),
  ]
  const events = pushedStream(() =>
    snapshot({ session: idle, messages: first, toolCalls: [], contextUsed: 31_000 }),
  )
  const { messages, toolCalls } = toolTurn("s-plan", [...LOOKED, proposal("p1", plan)], 0)
  const asked = request("c1", "p1", plan)
  return {
    path: "/projects/p-acme/sessions/s-plan",
    handlers: {
      ...baseHandlers({ projects, sessions: [idle, ...backgroundThreads], views: {} }),
      "Sessions.subscribe": events.handler,
      "Sessions.sendMessage": ({ text }: { readonly text: string }) => {
        events.push({ _tag: "AgentMessage", message: userText("s-plan", text, 0) })
        events.push({ _tag: "SessionUpdated", session: running })
        messages.forEach((each, index) => {
          setTimeout(() => events.push({ _tag: "AgentMessage", message: each }), 200 + index * 60)
        })
        toolCalls.forEach((toolCall, index) => {
          setTimeout(() => events.push({ _tag: "ToolCallStarted", toolCall }), 210 + index * 120)
        })
        setTimeout(() => {
          events.push({ _tag: "ApprovalRequested", approval: asked })
          events.push({ _tag: "SessionUpdated", session: thread() })
        }, 900)
        return value(undefined)
      },
      "Approvals.decideConfirmation": ({ decision }: { readonly decision: "allow" | "deny" }) => {
        const decided = request("c1", "p1", plan, {
          status: decision === "allow" ? "allowed" : "denied",
          decidedAt: at(0),
        })
        events.push({ _tag: "ApprovalResolved", approval: decided })
        events.push({ _tag: "SessionUpdated", session: running })
        return value(decided._tag === "confirmation" ? decided.confirmation : undefined)
      },
    },
  }
}

const settled = (
  answer: Partial<PendingConfirmation>,
  after: ReadonlyArray<ToolStep>,
  reply: string,
  autonomy: Autonomy,
): Scenario => {
  const { messages, toolCalls } = toolTurn(
    "s-plan",
    [
      ...LOOKED,
      proposal("p1", SHORT, {
        status: answer.status === "allowed" ? "succeeded" : "denied",
        output: "Decided.",
      }),
      ...after,
    ],
    -5,
  )
  const idle = thread({ status: "idle", autonomy })
  return {
    path: "/projects/p-acme/sessions/s-plan",
    handlers: baseHandlers({
      projects,
      sessions: [idle, ...backgroundThreads],
      views: {
        "s-plan": [
          snapshot({
            session: idle,
            messages: [
              ASK,
              ...messages,
              assistantText("s-plan", reply, -1),
              turnResult("s-plan", -1, 212_000),
            ],
            toolCalls,
            approvals: [request("c1", "p1", SHORT, { decidedAt: at(-3), ...answer })],
            contextUsed: 58_000,
          }),
        ],
      },
    }),
  }
}

export const planScenarios: Readonly<Record<string, Scenario>> = {
  "plan-waiting": scenario(SHORT),
  "plan-long": scenario(LONG),
  "plan-changed": scenario(LONG, true),
  "plan-arrives": arriving(LONG),
  "plan-arrives-short": arriving(SHORT),
  "plan-accepted": settled(
    { status: "allowed", comment: "Keep the 30 days as the default." },
    [
      {
        id: "t4",
        name: "Edit",
        input: {
          file_path: "src/reports/range.ts",
          old_string: "export const days = 30",
          new_string: "export const rangeFrom = (search: URLSearchParams) => clampRange(search)",
        },
        output: "The file src/reports/range.ts has been updated.",
      },
      { id: "t5", name: "Bash", input: { command: "npm test" }, output: "Tests 48 passed" },
    ],
    "The reports page has a range picker now, and the link keeps the range. Links without one still show the last 30 days.",
    "auto",
  ),
  "plan-kept": settled(
    { status: "denied" },
    [],
    "Sure, let's talk it over. What should be different?",
    "plan",
  ),
}
