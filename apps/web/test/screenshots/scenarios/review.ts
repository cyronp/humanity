import {
  type CommitSummary,
  DEFAULT_EDITOR_PREFERENCES,
  type PullRequestComment,
  type Session,
  type SessionEvent,
  type Skill,
  SyncUnavailable,
} from "@humanity/contracts"
import { diffSignature } from "@/features/diff/viewedFiles"
import {
  assistantText,
  at,
  fileDiff,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  turnResult,
  userText,
  openTools,
} from "../fixtures.ts"
import { failure, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { ACME, backgroundThreads, projects } from "./world.ts"

const WORKTREE = "C:/Users/dev/.humanity/worktrees/p-acme/s-range"

export const range = session({
  id: "s-range",
  projectId: ACME,
  title: "Let the reports page pick its date range",
  branch: "humanity/51b0-reports-range",
  inWorktree: true,
  worktreePath: WORKTREE,
  status: "idle",
  updatedAt: at(-2),
})

const sessions: ReadonlyArray<Session> = [
  range,
  ...backgroundThreads.filter((each) => each.id !== range.id),
]

const skill = (
  name: string,
  description: string,
  source: Skill["source"],
  invocation = `/${name}`,
): Skill => ({
  name,
  description,
  source,
  invocation,
  instructions: null,
  location: `C:/Users/dev/skills/${name}/SKILL.md`,
  nativeTo: source === "user" ? ["codex"] : ["claude-code"],
  enabled: true,
  keptBy: [],
})

const SKILLS: ReadonlyArray<Skill> = [
  skill("review-pr", "Review the branch's pull request like a senior engineer would", "humanity"),
  skill("release-notes", "Write release notes from the commits since the last tag", "project"),
  skill("react-perf", "Find needless re-renders and slow effects in React components", "project"),
  skill(
    "refactor-safely",
    "Refactor in small, tested steps and keep behaviour identical",
    "user",
    "Use the refactor-safely skill.",
  ),
  skill("repro-bug", "Reproduce a reported bug with a failing test before fixing it", "user"),
  skill("db-migrations", "Write reversible SQL migrations for the reports schema", "project"),
]

const rangeTurns = () => {
  const explore = toolTurn(
    range.id,
    [
      {
        id: "tu-read",
        name: "Read",
        input: { file_path: `${WORKTREE}/src/reports/ReportsPage.tsx` },
        output: "…",
      },
      {
        id: "tu-grep",
        name: "Grep",
        input: { pattern: "requireAuth", path: "src" },
        output: "src/server/app.ts\nsrc/reports/routes.ts",
      },
      {
        id: "tu-edit",
        name: "Edit",
        input: {
          file_path: `${WORKTREE}/src/server/app.ts`,
          old_string: 'app.use("/reports", reports)',
          new_string: 'app.use("/reports", requireAuth, reports)',
        },
        output: "The file was updated.",
      },
    ],
    -40,
  )
  const fix = toolTurn(
    range.id,
    [
      {
        id: "tu-test",
        name: "Bash",
        input: { command: "npm test -- src/reports" },
        output: "FAIL src/reports/range.test.ts\n  ✕ clamps to 90 days",
        status: "failed",
      },
      {
        id: "tu-range",
        name: "Edit",
        input: {
          file_path: `${WORKTREE}/src/reports/range.ts`,
          old_string: "return days",
          new_string: "return Math.min(days, MAX_DAYS)",
        },
        output: "The file was updated.",
      },
      {
        id: "tu-auth",
        name: "Edit",
        input: {
          file_path: `${WORKTREE}/src/auth/requireAuth.ts`,
          old_string: "if (!session)",
          new_string: "if (session === undefined || session.expired)",
        },
        output: "The file was updated.",
      },
    ],
    -20,
  )
  const messages = [
    userText(
      range.id,
      "Let the reports page pick 7, 30 or 90 days, and put the route behind requireAuth.",
      -42,
    ),
    ...explore.messages,
    assistantText(
      range.id,
      "The picker is in, and `src/server/app.ts` mounts `/reports` behind `requireAuth`.",
      -36,
    ),
    turnResult(range.id, -35.8, 312_000),
    userText(
      range.id,
      "The range tests fail. Fix them, and expired sessions should get a 401.",
      -22,
    ),
    ...fix.messages,
    assistantText(
      range.id,
      "`rangeOf` now clamps to `MAX_DAYS`, and `requireAuth` answers 401 for an expired session. The reports tests pass.",
      -15,
    ),
    turnResult(range.id, -14.8, 418_000),
    userText(range.id, "Add a test for the auth expiry too.", -10),
    assistantText(
      range.id,
      "Added `requireAuth.test.ts` with an expired and a valid session; both pass.",
      -6,
    ),
    turnResult(range.id, -5.8, 96_000),
  ]
  return { messages, toolCalls: [...explore.toolCalls, ...fix.toolCalls] }
}

const rangeView = (contextUsed: number): SessionEvent => {
  const { messages, toolCalls } = rangeTurns()
  return snapshot({ session: range, messages, toolCalls, contextUsed })
}

const lines = (...rows: ReadonlyArray<string>) => [...rows, ""].join("\n")

const DIFFS = [
  fileDiff(
    "src/reports/range.ts",
    lines(
      'import { MAX_DAYS } from "./limits"',
      "",
      "export const rangeOf = (days: number) => {",
      "  const span = days",
      "  const end = new Date()",
      "  const start = new Date(end.getTime() - span * DAY_MS)",
      "  return { start, end }",
      "}",
    ),
    lines(
      'import { MAX_DAYS, MIN_DAYS } from "./limits"',
      "",
      "export const rangeOf = (days: number) => {",
      "  const span = Math.min(Math.max(days, MIN_DAYS), MAX_DAYS)",
      "  const end = new Date()",
      "  const start = new Date(end.getTime() - span * DAY_MS)",
      "  return { start, end, span }",
      "}",
    ),
  ),
  fileDiff(
    "src/auth/requireAuth.ts",
    lines(
      "export const requireAuth: RequestHandler = async (req, res, next) => {",
      "  const session = await sessions.get(req.signedCookies.sid)",
      "  if (!session) return res.status(401).end()",
      "  req.user = session.user",
      "  next()",
      "}",
    ),
    lines(
      "export const requireAuth: RequestHandler = async (req, res, next) => {",
      "  const session = await sessions.get(req.signedCookies.sid)",
      "  if (session === undefined || session.expiresAt < Date.now()) {",
      '    return res.status(401).json({ error: "session_expired" })',
      "  }",
      "  req.user = session.user",
      "  next()",
      "}",
    ),
  ),
  fileDiff(
    "src/server/app.ts",
    lines(
      'import express from "express"',
      'import { reports } from "./routes/reports"',
      "",
      "export const app = express()",
      'app.use("/reports", reports)',
    ),
    lines(
      'import express from "express"',
      'import { requireAuth } from "../auth/requireAuth"',
      'import { reports } from "./routes/reports"',
      "",
      "export const app = express()",
      'app.use("/reports", requireAuth, reports)',
    ),
  ),
  fileDiff(
    "src/reports/ReportsPage.tsx",
    lines('import { Chart } from "../components/Chart"', "", "export function ReportsPage() {"),
    lines(
      'import { Chart } from "../components/Chart"',
      'import { RangePicker } from "./RangePicker"',
      "",
      "export function ReportsPage() {",
    ),
  ),
  fileDiff(
    "src/reports/RangePicker.tsx",
    "",
    lines(
      "const OPTIONS = [7, 30, 90] as const",
      "",
      "export function RangePicker({ value, onChange }: RangePickerProps) {",
      "  return <SegmentedControl options={OPTIONS} value={value} onChange={onChange} />",
      "}",
    ),
  ),
  fileDiff(
    "src/reports/limits.ts",
    lines("export const MAX_DAYS = 90"),
    lines("export const MIN_DAYS = 1", "export const MAX_DAYS = 90"),
  ),
  fileDiff(
    "src/auth/requireAuth.test.ts",
    "",
    lines(
      'it("answers 401 for an expired session", async () => {',
      "  const res = await request(app).get('/reports').set('Cookie', expired)",
      "  expect(res.status).toBe(401)",
      "})",
    ),
  ),
]

const VIEWED = Object.fromEntries(
  DIFFS.filter((file) =>
    ["src/reports/limits.ts", "src/reports/ReportsPage.tsx", "src/server/app.ts"].includes(
      file.filePath,
    ),
  ).map((file) => [`${file.kind}:${file.filePath}`, diffSignature(file)]),
)

const commit = (overrides: Partial<CommitSummary> & { readonly hash: string }): CommitSummary => ({
  shortHash: overrides.hash.slice(0, 7),
  subject: "",
  author: "Claude",
  committedAt: at(-30),
  files: 2,
  insertions: 10,
  deletions: 2,
  pushed: true,
  url: `https://github.com/acme/acme-dashboard/commit/${overrides.hash}`,
  avatarUrl: null,
  ...overrides,
})

const COMMITS: ReadonlyArray<CommitSummary> = [
  commit({
    hash: "9f1c2e7a4b",
    subject: "fix: answer 401 for an expired session",
    committedAt: at(-12),
    files: 2,
    insertions: 9,
    deletions: 1,
    pushed: false,
    url: null,
  }),
  commit({
    hash: "51b0c3e9a1",
    subject: "feat: clamp report ranges to 1–90 days",
    committedAt: at(-28),
    files: 2,
    insertions: 3,
    deletions: 2,
  }),
  commit({
    hash: "3ad7710c52",
    subject: "feat: let the reports page pick 7, 30 or 90 days",
    committedAt: at(-50),
    author: "dev",
    files: 3,
    insertions: 31,
    deletions: 4,
  }),
]

const comment = (overrides: Partial<PullRequestComment> & { readonly id: string }) =>
  ({
    kind: "inline",
    author: "maya-k",
    avatarUrl: null,
    body: "",
    createdAt: at(-40),
    url: null,
    path: null,
    line: null,
    reviewState: null,
    ...overrides,
  }) as PullRequestComment

export const PULL_REQUEST = {
  forge: "github",
  number: 218,
  title: "Let the reports page pick its date range",
  body: "Adds a 7/30/90-day picker to the reports page and a server route for the rows.",
  url: "https://github.com/acme/acme-dashboard/pull/218",
  state: "open",
  base: "main",
  head: "humanity/51b0-reports-range",
  headSha: "51b0c3e9a1",
  author: "dev",
  createdAt: at(-120),
  mergedAt: null,
}

const feed = {
  pullRequest: PULL_REQUEST,
  comments: [
    comment({
      id: "review-1",
      kind: "review",
      reviewState: "COMMENTED",
      body: "Close. One thing inline.",
      createdAt: at(-50),
    }),
    comment({
      id: "inline-41",
      path: "src/reports/range.ts",
      line: 4,
      body: "Clamp this to `MAX_DAYS`; a 120-day link from an old email breaks the chart.",
    }),
  ],
}

export const common = {
  projects,
  sessions,
  files: DIFFS.map((file) => file.filePath),
  diffs: { [range.id]: DIFFS },
  commits: COMMITS,
  publication: {
    branch: range.branch,
    upstream: `origin/${range.branch}`,
  },
  views: { [range.id]: [rangeView(110_000)] },
  extra: {
    "Extensions.list": () => value({ mcpServers: [], skills: SKILLS }),
    "Preferences.getEditor": () => value(DEFAULT_EDITOR_PREFERENCES),
    "Sessions.commitDiff": () => value(DIFFS.slice(0, 2)),
    "PullRequests.files": () =>
      value({ number: 218, base: "main", headSha: "51b0c3e9a1", files: DIFFS.slice(0, 3) }),
  },
}

export const composerSlashMenu: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  handlers: baseHandlers(common),
}

export const splitDiffAndTriage: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  storage: {
    ...openTools("s-range", { tool: "git", maximized: true }),
    "humanity.preferences": JSON.stringify({ diffLayout: "split" }),
    "humanity.viewed.s-range": JSON.stringify(VIEWED),
  },
  handlers: baseHandlers(common),
}

export const commitsDiffAndPrReview: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  storage: {
    ...openTools("s-range", { tool: "git" }, "commits"),
    "humanity.panelWidth": "720",
  },
  handlers: baseHandlers({ ...common, feed: feed as never }),
}

export const prReviewVerdict: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  storage: {
    ...openTools("s-range", { tool: "git" }, "pull-request"),
    "humanity.panelWidth": "720",
  },
  handlers: baseHandlers({ ...common, feed: feed as never }),
}

export const rebaseConflictHelper: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  storage: {
    ...openTools("s-range", { tool: "git" }, "commits"),
  },
  handlers: baseHandlers({
    ...common,
    extra: {
      ...common.extra,
      "PullRequests.syncStatus": () =>
        value({
          branch: range.branch,
          hasRemote: true,
          target: "origin/main",
          pushes: true,
          behind: 3,
          ahead: 2,
          fetchedAt: at(-1),
          fetchError: null,
        }),
      "PullRequests.sync": () =>
        failure(
          new SyncUnavailable({
            reason:
              "Nothing was changed: replaying humanity/51b0-reports-range's 2 commits onto origin/main conflicts in src/server/app.ts, src/reports/range.ts. Ask the agent to rebase onto origin/main and resolve the conflicts, then sync again.",
            conflicts: {
              branch: range.branch,
              target: "origin/main",
              commits: 2,
              files: ["src/server/app.ts", "src/reports/range.ts", "src/auth/requireAuth.ts"],
            },
          }),
        ),
    },
  }),
}

export const transcriptSearchAndMeters: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  handlers: baseHandlers({
    ...common,
    extra: {
      ...common.extra,
      "Sessions.budget": () => value(null),
      "Sessions.sendMessage": () => value("sent"),
    },
  }),
}
