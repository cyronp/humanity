import type { Approval, Session, ThreadTelemetry } from "@humanity/contracts"
import { at, changeApproval, confirmationApproval, type Scenario, session } from "../fixtures.ts"
import { value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { ACME, BILLING, projects } from "./world.ts"

const sessions: Array<Session> = []
const telemetry: Array<ThreadTelemetry> = []

const thread = (
  id: string,
  title: string,
  minutes: number,
  extra: Partial<Parameters<typeof session>[0]> = {},
  facts: Partial<ThreadTelemetry> = {},
) => {
  const made = session({
    id,
    projectId: ACME,
    title,
    branch: `humanity/${id}`,
    inWorktree: true,
    worktreePath: `C:/Users/dev/.humanity/worktrees/p-acme/${id}`,
    status: "idle",
    updatedAt: at(-minutes),
    ...extra,
  })
  sessions.push(made)
  telemetry.push({
    sessionId: made.id,
    pending: 0,
    activity: null,
    backgroundAgents: 0,
    progress: null,
    stuck: null,
    stopped: null,
    diff: null,
    toReview: null,
    pullRequest: null,
    ...facts,
  })
}

const pullRequest = (
  number: number,
  extra: Partial<NonNullable<ThreadTelemetry["pullRequest"]>> = {},
): ThreadTelemetry["pullRequest"] => ({
  number,
  state: "open",
  ci: null,
  own: true,
  mergesWhenReady: false,
  ...extra,
})

thread("clean-build", "Clean up old build output", 6, { status: "waiting_for_human" })
thread("onboarding", "Redesign the onboarding checklist", 4, { status: "waiting_for_human" })
thread("invoice-csv", "Add CSV export to invoices", 3, { status: "waiting_for_human" })
thread("uploads-s3", "Move uploads to S3", 41, { status: "error" })
thread(
  "search-index",
  "Rebuild the search index",
  38,
  { status: "error" },
  { stopped: { _tag: "limit", resetsAt: at(95), goesOnAt: null } },
)
thread(
  "cache-reports",
  "Cache the reports query",
  34,
  {},
  { pullRequest: pullRequest(231, { ci: "failing" }) },
)
thread(
  "export-pdf",
  "Export reports as PDF",
  9,
  { unreadAt: at(-9) },
  { toReview: { files: 3, additions: 120, deletions: 14, commits: 0 } },
)
thread(
  "tidy-settings",
  "Tidy the settings page",
  21,
  {},
  { pullRequest: pullRequest(228, { ci: "pending" }) },
)
thread(
  "reports-range",
  "Let the reports page pick its date range",
  0,
  { status: "running" },
  {
    activity: "Editing ReportsPage.tsx",
    progress: { done: 3, total: 4, step: "Wire the chart to the range" },
  },
)
thread(
  "release-notes",
  "Write the release notes",
  1,
  { status: "running" },
  { activity: "Reading CHANGELOG.md" },
)
thread(
  "bullmq",
  "Migrate the queue to BullMQ",
  2,
  { status: "running" },
  {
    activity: "Reading worker.ts",
    progress: { done: 2, total: 9, step: "Port the retry rules" },
  },
)
thread("audit", "Audit every use of the old API", 3, {}, { backgroundAgents: 2 })
thread(
  "fast-tests",
  "Speed up the test suite",
  12,
  { status: "running" },
  { activity: "Running npm test", stuck: { key: "k", command: "npm test", count: 3 } },
)
thread(
  "audit-log",
  "Backfill the audit log",
  26,
  { status: "error" },
  { stopped: { _tag: "limit", resetsAt: at(95), goesOnAt: at(96) } },
)
thread(
  "billing",
  "Rename the billing module",
  48,
  {},
  { pullRequest: pullRequest(240, { ci: "pending", mergesWhenReady: true }) },
)
thread(
  "config",
  "Split the config loader",
  52,
  { status: "interrupted" },
  { stopped: { _tag: "human" } },
)
thread(
  "queue-names",
  "Name the queues by team",
  54,
  { status: "interrupted" },
  { stopped: { _tag: "restart" } },
)
thread("ci-image", "Pin the CI image", 57, { cliSince: at(-57) })
thread("reports-flag", "Remove the reports flag", 58, {
  startsAfter: { queuedId: "q", threads: ["reports-range"] },
})
thread(
  "legacy-importer",
  "Drop the legacy importer",
  118,
  {},
  { pullRequest: pullRequest(212, { state: "merged" }) },
)
thread("webhook-retries", "Explain the webhook retries", 180)

const everyStatus = { sessions: sessions.splice(0), telemetry: telemetry.splice(0) }

thread(
  "checkout",
  "Rework the checkout",
  2,
  { status: "running", projectId: BILLING },
  { pullRequest: pullRequest(251, { ci: "pending" }) },
)
thread("checkout-tests", "Test the checkout", 1, {
  status: "running",
  projectId: BILLING,
  parentId: "checkout",
  provider: "codex",
})
thread(
  "checkout-copy",
  "Write the checkout's texts",
  1,
  { status: "running", projectId: BILLING, parentId: "checkout", provider: "antigravity" },
  { activity: "Editing texts.ts" },
)
for (const [run, provider] of (["claude-code", "codex", "kiro"] as const).entries()) {
  thread(
    `chart-${run}`,
    "Draw the revenue chart",
    20,
    { provider, groupId: "chart" },
    { toReview: { files: 2, additions: 40, deletions: 3, commits: 0 } },
  )
}
thread("no-project", "Compare two hosting plans", 90, {
  projectId: "no-project",
  branch: "",
  inWorktree: false,
  provider: "kiro",
})
thread(
  "launch-page",
  "Build the launch page",
  30,
  { sidebarGroupId: "launch" },
  { toReview: { files: 5, additions: 210, deletions: 8, commits: 0 } },
)
thread("launch-email", "Write the launch email", 45, {
  sidebarGroupId: "launch",
  provider: "antigravity",
})
thread("old-parser", "Remove the old date parser from every page that still uses it", 4000, {
  status: "ended",
  provider: "codex",
})
thread("old-spike", "Try the new router", 5000, { status: "ended" })

const pending: ReadonlyArray<Approval> = [
  changeApproval({
    id: "c1",
    sessionId: "invoice-csv",
    toolUseId: "t1",
    filePath: "C:/Users/dev/.humanity/worktrees/p-acme/invoice-csv/src/invoices/csv.ts",
    original: "",
    proposed: "export {}\n",
  }),
  confirmationApproval({
    id: "c2",
    sessionId: "onboarding",
    toolUseId: "t2",
    toolName: "AskUserQuestion",
    input: {
      questions: [
        {
          question: "Should finished steps stay in the list?",
          header: "Steps",
          options: [
            { label: "Yes", description: "" },
            { label: "No", description: "" },
          ],
          multiSelect: false,
        },
      ],
    },
  }),
  confirmationApproval({
    id: "c3",
    sessionId: "clean-build",
    toolUseId: "t3",
    toolName: "Bash",
    input: { command: "rm -rf dist .turbo" },
  }),
]

const statuses: Scenario = {
  path: "/",
  handlers: baseHandlers({ projects, ...everyStatus, views: {}, pending }),
}

export const sidebarStatuses: Readonly<Record<string, Scenario>> = {
  "sidebar-statuses": statuses,
  "sidebar-families": {
    path: "/",
    handlers: {
      ...baseHandlers({ projects, sessions, telemetry, views: {} }),
      "Sessions.sidebarGroups": () =>
        value([{ id: "launch", name: "Launch", parentId: null, position: 0, createdAt: at(-90) }]),
    },
  },
  "sidebar-statuses-minimal": {
    ...statuses,
    storage: { "humanity.preferences": JSON.stringify({ threadRows: "minimal" }) },
  },
}
