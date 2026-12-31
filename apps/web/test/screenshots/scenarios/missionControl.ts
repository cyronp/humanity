import {
  type Approval,
  DEFAULT_EDITOR_PREFERENCES,
  type Session,
  type SessionEvent,
  type ThreadTelemetry,
} from "@humanity/contracts"
import {
  assistantText,
  at,
  changeApproval,
  confirmationApproval,
  fileDiff,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  turnResult,
  userText,
  openTools,
} from "../fixtures.ts"
import { value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { ACME, BILLING, projects } from "./world.ts"

const ACME_WORKTREES = "C:/Users/dev/.humanity/worktrees/p-acme"

const auth = session({
  id: "s-auth",
  projectId: ACME,
  title: "Refactor auth middleware to use sessions",
  branch: "humanity/a41c-refactor-auth",
  inWorktree: true,
  worktreePath: `${ACME_WORKTREES}/s-auth`,
  autonomy: "ask",
  status: "waiting_for_human",
  unreadAt: at(-1),
  updatedAt: at(-1),
})

const invoices = session({
  id: "s-invoices",
  projectId: BILLING,
  title: "Add CSV export to invoices page",
  branch: "humanity/77de-invoice-csv",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-billing/s-invoices",
  provider: "codex",
  model: "gpt-5.5-codex",
  autonomy: "ask",
  status: "waiting_for_human",
  updatedAt: at(-3),
})

const onboarding = session({
  id: "s-onboarding",
  projectId: ACME,
  title: "Redesign the onboarding checklist",
  branch: "humanity/c2f0-onboarding",
  inWorktree: true,
  worktreePath: `${ACME_WORKTREES}/s-onboarding`,
  status: "waiting_for_human",
  updatedAt: at(-4),
})

const range = session({
  id: "s-range",
  projectId: ACME,
  title: "Let the reports page pick its date range",
  branch: "humanity/51b0-reports-range",
  inWorktree: true,
  worktreePath: `${ACME_WORKTREES}/s-range`,
  status: "running",
  updatedAt: at(0),
})

const flaky = session({
  id: "s-flaky",
  projectId: ACME,
  title: "Fix flaky date picker test",
  branch: "humanity/e81a-flaky-picker",
  inWorktree: true,
  worktreePath: `${ACME_WORKTREES}/s-flaky`,
  status: "idle",
  updatedAt: at(-18),
})

const docs = session({
  id: "s-docs",
  projectId: BILLING,
  title: "Document the webhook retry policy",
  branch: "docs/webhook-retries",
  status: "idle",
  updatedAt: at(-55),
})

const oldThread = session({
  id: "s-legacy",
  projectId: ACME,
  title: "Drop the legacy CSV importer",
  branch: "humanity/09bb-legacy-importer",
  inWorktree: true,
  worktreePath: `${ACME_WORKTREES}/s-legacy`,
  status: "ended",
  updatedAt: at(-300),
})

const SESSION_BEFORE = [
  'import type { RequestHandler } from "express"',
  'import { verifyJwt } from "./jwt"',
  "",
  "export const requireUser: RequestHandler = (req, res, next) => {",
  '  const token = req.headers.authorization?.replace("Bearer ", "")',
  "  const user = token === undefined ? undefined : verifyJwt(token)",
  "  if (user === undefined) return res.status(401).end()",
  "  req.user = user",
  "  next()",
  "}",
  "",
].join("\n")

const SESSION_AFTER = [
  'import type { RequestHandler } from "express"',
  'import { sessions } from "./sessionStore"',
  "",
  "export const requireUser: RequestHandler = async (req, res, next) => {",
  "  const id = req.signedCookies.sid",
  "  const session = id === undefined ? undefined : await sessions.get(id)",
  "  if (session === undefined || session.expiresAt < Date.now()) {",
  "    return res.status(401).end()",
  "  }",
  "  req.user = session.user",
  "  next()",
  "}",
  "",
].join("\n")

const HUSKY_BEFORE = ["#!/usr/bin/env sh", "npx lint-staged", ""].join("\n")
const HUSKY_AFTER = ["#!/usr/bin/env sh", "npx lint-staged", "npm run test -- src/auth", ""].join(
  "\n",
)

const CSV_EXPORT = [
  'import type { Invoice } from "./types"',
  "",
  "const escape = (cell: string) =>",
  '  /[",\\n]/.test(cell) ? `"${cell.replaceAll(\'"\', \'""\')}"` : cell',
  "",
  "export const invoicesToCsv = (invoices: ReadonlyArray<Invoice>): string =>",
  "  [",
  '    ["Number", "Customer", "Issued", "Total"],',
  "    ...invoices.map((invoice) => [",
  "      invoice.number,",
  "      invoice.customer.name,",
  "      invoice.issuedAt.slice(0, 10),",
  "      invoice.total.toFixed(2),",
  "    ]),",
  "  ]",
  '    .map((row) => row.map(escape).join(","))',
  '    .join("\\n")',
  "",
].join("\n")

const pending: ReadonlyArray<Approval> = [
  changeApproval({
    id: "ch-session",
    sessionId: auth.id,
    toolUseId: "tu-session",
    filePath: "src/auth/requireUser.ts",
    original: SESSION_BEFORE,
    proposed: SESSION_AFTER,
  }),
  confirmationApproval({
    id: "cf-test",
    sessionId: auth.id,
    toolUseId: "tu-test",
    toolName: "Bash",
    input: {
      command: "npm run test -- src/auth --reporter=dot",
      description: "Run the auth tests against the session store",
    },
  }),
  changeApproval({
    id: "ch-husky",
    sessionId: auth.id,
    toolUseId: "tu-husky",
    filePath: ".husky/pre-commit",
    original: HUSKY_BEFORE,
    proposed: HUSKY_AFTER,
  }),
  changeApproval({
    id: "ch-csv",
    sessionId: invoices.id,
    toolUseId: "tu-csv",
    toolName: "ApplyPatch",
    filePath: "src/invoices/csv.ts",
    original: "",
    proposed: CSV_EXPORT,
  }),
  confirmationApproval({
    id: "cf-question",
    sessionId: onboarding.id,
    toolUseId: "tu-question",
    toolName: "AskUserQuestion",
    input: {
      questions: [
        {
          header: "Checklist",
          question: "Should finished onboarding steps stay in the checklist, or move out of it?",
          options: [
            { label: "Stay, struck through", description: "People see how far they got" },
            { label: "Move to a Done list", description: "The checklist only shows what is left" },
            { label: "Disappear", description: "Shortest list, no history" },
          ],
        },
      ],
    },
  }),
]

const telemetry: ReadonlyArray<ThreadTelemetry> = [
  {
    sessionId: auth.id,
    pending: 3,
    activity: null,
    backgroundAgents: 0,
    progress: null,
    stuck: null,
    stopped: null,
    diff: {
      files: 4,
      additions: 86,
      deletions: 31,
      paths: [
        "src/auth/requireUser.ts",
        "src/auth/sessionStore.ts",
        "src/server/app.ts",
        "src/reports/queries.ts",
      ],
    },
    toReview: { files: 4, additions: 86, deletions: 31, commits: 0 },
    pullRequest: { number: 214, state: "draft", ci: "pending", own: true, mergesWhenReady: false },
  },
  {
    sessionId: invoices.id,
    pending: 1,
    activity: null,
    backgroundAgents: 0,
    progress: null,
    stuck: null,
    stopped: null,
    diff: { files: 2, additions: 41, deletions: 3, paths: ["src/invoices/csv.ts"] },
    toReview: { files: 2, additions: 41, deletions: 3, commits: 0 },
    pullRequest: null,
  },
  {
    sessionId: onboarding.id,
    pending: 1,
    activity: null,
    backgroundAgents: 0,
    progress: null,
    stuck: null,
    stopped: null,
    diff: null,
    toReview: null,
    pullRequest: null,
  },
  {
    sessionId: range.id,
    pending: 0,
    activity: "Editing src/reports/ReportsPage.tsx",
    backgroundAgents: 0,
    progress: null,
    stuck: null,
    stopped: null,
    diff: {
      files: 3,
      additions: 58,
      deletions: 12,
      paths: ["src/reports/ReportsPage.tsx", "src/reports/range.ts", "src/server/app.ts"],
    },
    toReview: { files: 3, additions: 58, deletions: 12, commits: 0 },
    pullRequest: { number: 218, state: "open", ci: "failing", own: true, mergesWhenReady: false },
  },
  {
    sessionId: flaky.id,
    pending: 0,
    activity: null,
    backgroundAgents: 0,
    progress: null,
    stuck: null,
    stopped: null,
    diff: { files: 1, additions: 6, deletions: 9, paths: ["src/components/DatePicker.test.tsx"] },
    toReview: { files: 1, additions: 6, deletions: 9, commits: 0 },
    pullRequest: { number: 209, state: "open", ci: "passing", own: true, mergesWhenReady: false },
  },
  {
    sessionId: docs.id,
    pending: 0,
    activity: null,
    backgroundAgents: 0,
    progress: null,
    stuck: null,
    stopped: null,
    diff: null,
    toReview: null,
    pullRequest: { number: 77, state: "merged", ci: "passing", own: true, mergesWhenReady: false },
  },
]

const sessions: ReadonlyArray<Session> = [range, auth, invoices, onboarding, flaky, docs, oldThread]

const rangeView = (): SessionEvent => {
  const turn = toolTurn(
    range.id,
    [
      {
        id: "tu-read",
        name: "Read",
        input: { file_path: `${range.worktreePath}/src/reports/ReportsPage.tsx` },
        output: "…",
      },
      {
        id: "tu-edit",
        name: "Edit",
        input: {
          file_path: `${range.worktreePath}/src/server/app.ts`,
          old_string: 'app.use("/reports", reports)',
          new_string: 'app.use("/reports", requireUser, reports)',
        },
        output: "The file was updated.",
      },
    ],
    -8,
  )
  return snapshot({
    session: range,
    messages: [
      userText(
        range.id,
        "Let the reports page pick 7, 30 or 90 days, and serve the rows from a route of its own.",
        -10,
      ),
      ...turn.messages,
      assistantText(
        range.id,
        "The picker is in and `src/server/app.ts` mounts the new `/reports` route. Wiring the chart to the range next.",
        -6,
      ),
      turnResult(range.id, -5.8),
    ],
    toolCalls: turn.toolCalls,
    contextUsed: 44_000,
  })
}

const RANGE_DIFFS = [
  fileDiff(
    "src/server/app.ts",
    [
      'import express from "express"',
      'import { reports } from "./routes/reports"',
      "",
      "export const app = express()",
      'app.use("/reports", reports)',
      "",
    ].join("\n"),
    [
      'import express from "express"',
      'import { requireUser } from "../auth/requireUser"',
      'import { reports } from "./routes/reports"',
      "",
      "export const app = express()",
      'app.use("/reports", requireUser, reports)',
      "",
    ].join("\n"),
  ),
  fileDiff(
    "src/reports/range.ts",
    "",
    [
      "export const MAX_DAYS = 90",
      "",
      "export const rangeOf = (days: number, today: Date) => {",
      "  const span = Math.min(Math.max(days, 1), MAX_DAYS)",
      "  const from = new Date(today)",
      "  from.setDate(today.getDate() - span)",
      "  return { from, to: today }",
      "}",
      "",
    ].join("\n"),
  ),
  fileDiff(
    "src/reports/ReportsPage.tsx",
    ['import { Chart } from "../components/Chart"', "", "export function ReportsPage() {", ""].join(
      "\n",
    ),
    [
      'import { Chart } from "../components/Chart"',
      'import { RangePicker } from "./RangePicker"',
      "",
      "export function ReportsPage() {",
      "",
    ].join("\n"),
  ),
]

const NOTES = [
  "## Reports range",
  "",
  "- [x] Picker with 7 / 30 / 90 days",
  "- [x] `/reports` route behind `requireUser`",
  "- [ ] Clamp old links past 90 days",
  "- [ ] Ask Maya whether the chart keeps its y-axis per range",
  "",
  "Auth thread also touches `src/server/app.ts`: merge that one first.",
].join("\n")

export const common = {
  projects,
  sessions,
  pending,
  telemetry,
  files: ["src/server/app.ts", "src/reports/range.ts", "src/reports/ReportsPage.tsx"],
  diffs: { [range.id]: RANGE_DIFFS },
  views: { [range.id]: [rangeView()] },
  extra: {
    "Sessions.notes": () => value({ text: NOTES, updatedAt: at(-15) }),
    "Preferences.getEditor": () => value(DEFAULT_EDITOR_PREFERENCES),
  },
}

export const approvalInbox: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  handlers: baseHandlers(common),
}

export const sidebarTelemetryAndBulk: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  handlers: baseHandlers(common),
}

export const fileOverlapRadar: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  storage: {
    ...openTools("s-range", { tool: "git" }),
  },
  handlers: baseHandlers(common),
}

export const splitShelfLayout: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  storage: {
    ...openTools("s-range", { tool: "git", split: "notes" }),
    "humanity.notes.preview": "1",
  },
  handlers: baseHandlers(common),
}
