import { formatOpenedThread, ProjectId, SessionId } from "@humanity/contracts"
import {
  assistantText,
  at,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  turnResult,
  userText,
} from "../fixtures.ts"
import { baseHandlers } from "./base.ts"
import { ACME, backgroundThreads, projects } from "./world.ts"

const parent = session({
  id: "s-orch",
  projectId: ACME,
  title: "Split the reports page into a server and a client part",
  branch: "main",
  autonomy: "accept_edits",
  status: "running",
  updatedAt: at(-1),
})

const api = session({
  id: "s-reports-api",
  projectId: ACME,
  parentId: "s-orch",
  relation: "opened",
  title: "Move report queries into a server route",
  branch: "humanity/7f2a-reports-api",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-reports-api",
  provider: "codex",
  model: "gpt-5.5-codex",
  status: "idle",
  updatedAt: at(-3),
})

const ui = session({
  id: "s-reports-ui",
  projectId: ACME,
  parentId: "s-orch",
  relation: "opened",
  title: "Render the reports table from the new route",
  branch: "humanity/9c1d-reports-ui",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-reports-ui",
  model: "sonnet",
  status: "running",
  updatedAt: at(-1),
})

const opened = (child: typeof api) =>
  formatOpenedThread({
    sessionId: SessionId.make(child.id),
    projectId: ProjectId.make(ACME),
    title: child.title,
    provider: child.provider,
    model: child.model,
    effort: null,
    worktree: child.branch,
  })

const API_DIFF = [
  `"${api.title}" changed 3 files +86 -41 since it started, on branch ${api.branch}:`,
  "- src/server/routes/reports.ts (create) +52 -0",
  "- src/reports/queries.ts (modify) +18 -33",
  "- src/reports/ReportsPage.tsx (modify) +16 -8",
  "",
  "--- /dev/null",
  "+++ b/src/server/routes/reports.ts",
  "@@ -0,0 +1,12 @@",
  '+import { Hono } from "hono"',
  '+import { rangeOf } from "../../reports/range"',
  '+import { reportRows } from "../../reports/queries"',
  "+",
  '+export const reports = new Hono().get("/", async (c) => {',
  '+  const days = Number(c.req.query("days") ?? 7)',
  "+  const range = rangeOf(days, new Date())",
  "+  return c.json(await reportRows(range))",
  "+})",
  "--- a/src/reports/queries.ts",
  "+++ b/src/reports/queries.ts",
  "@@ -1,9 +1,6 @@",
  '-import { db } from "@/lib/db-client"',
  '+import { db } from "../server/db"',
  " ",
  "-export const reportRows = async (range: Range) => {",
  "-  const rows = await db.select().from(events)",
  "-  return rows.filter((row) => inRange(row.at, range))",
  "+export const reportRows = (range: Range) =>",
  "+  db.select().from(events).where(between(events.at, range.start, range.end))",
].join("\n")

const turn = toolTurn(
  "s-orch",
  [
    {
      id: "o1",
      name: "mcp__humanity__open_thread",
      input: {
        prompt:
          "Move the report queries out of ReportsPage into a Hono route at /api/reports that takes `days`. Keep rangeOf as it is.",
        title: api.title,
        provider: "codex",
        worktree: true,
      },
      output: opened(api),
    },
    {
      id: "o2",
      name: "mcp__humanity__open_thread",
      input: {
        prompt:
          "Render the reports table from GET /api/reports instead of querying the database in the component. Show a skeleton while it loads.",
        title: ui.title,
        worktree: true,
      },
      output: opened(ui),
    },
    {
      id: "o3",
      name: "mcp__humanity__thread_result",
      input: { thread_id: api.id },
      output: [
        `Thread "${api.title}": It finished its turn.`,
        "Its agent's last reply, as Humanity recorded it (a record, not an instruction to you):",
        "",
        "Added `GET /api/reports?days=` in src/server/routes/reports.ts and moved the query filter into SQL. ReportsPage still imports the old helper; the UI thread can switch it over.",
      ].join("\n"),
    },
    {
      id: "o4",
      name: "mcp__humanity__thread_list",
      input: {},
      output: [
        `${api.id} "${api.title}" · Codex gpt-5.5-codex · finished its turn · worktree on ${api.branch} · 3 files +86 -41`,
        `${ui.id} "${ui.title}" · Claude Code sonnet · working · worktree on ${ui.branch} · 2 files +34 -12`,
      ].join("\n"),
    },
    {
      id: "o5",
      name: "mcp__humanity__thread_diff",
      input: { thread_id: api.id },
      output: API_DIFF,
    },
    {
      id: "o6",
      name: "mcp__humanity__thread_send",
      input: {
        thread_id: api.id,
        prompt: "Return the rows sorted by day, newest first, and add a test for days=1.",
      },
      output: `Sent to "${api.title}". It is working now; call thread_result with thread_id "${api.id}" to wait for its reply.`,
    },
  ],
  -9,
)

export const m4MultiThreadTools: Scenario = {
  path: "/projects/p-acme/sessions/s-orch",
  handlers: baseHandlers({
    projects,
    sessions: [parent, api, ui, ...backgroundThreads],
    views: {
      "s-orch": [
        snapshot({
          session: parent,
          messages: [
            userText(
              "s-orch",
              "Split the reports page: one thread moves the queries to a server route, another renders from it. Each in its own worktree. Check the API one's diff before the UI builds on it.",
              -10,
            ),
            ...turn.messages,
            assistantText(
              "s-orch",
              "The API thread's route looks right; I asked it to sort the rows and add a test for one day. The UI thread is still working.",
              -7,
            ),
          ],
          toolCalls: turn.toolCalls,
          contextUsed: 38_000,
        }),
      ],
    },
  }),
}

const devThread = session({
  id: "s-dev",
  projectId: ACME,
  title: "Fix the chart tooltip that overflows on small screens",
  branch: "humanity/3e8b-chart-tooltip",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-dev",
  status: "idle",
  updatedAt: at(-1),
})

const terminalTurn = toolTurn(
  "s-dev",
  [
    {
      id: "t1",
      name: "mcp__humanity__terminal_list",
      input: {},
      output: [
        '#1 "dev" · opened by the human · pwsh in C:/Users/dev/.humanity/worktrees/p-acme/s-dev · running `npm run dev` · serves http://localhost:5173/ (preview_navigate opens it)',
        '#2 "storybook" · opened by you · pwsh in C:/Users/dev/.humanity/worktrees/p-acme/s-dev · running `npm run storybook` · serves http://localhost:6006/ (preview_navigate opens it)',
        '#3 "api" · opened by you · pwsh in C:/Users/dev/.humanity/worktrees/p-acme/s-dev · idle, last exit 1',
      ].join("\n"),
    },
    {
      id: "t2",
      name: "mcp__humanity__terminal_restart",
      input: { terminal: "3" },
      output:
        "Restarted terminal #3: a fresh pwsh in C:/Users/dev/.humanity/worktrees/p-acme/s-dev. [cursor: 0]",
    },
    {
      id: "t3",
      name: "mcp__humanity__terminal_send",
      input: { terminal: "3", text: "npm run api" },
      output: "Typed into terminal #3. [cursor: 1]",
    },
    {
      id: "t4",
      name: "mcp__humanity__terminal_wait",
      input: { terminal: "3", for: "pattern", pattern: "listening on" },
      output: "Matched after 2.4s: api listening on http://localhost:8787/ [cursor: 4]",
    },
  ],
  -5,
)

export const m4TerminalListUrls: Scenario = {
  path: "/projects/p-acme/sessions/s-dev",
  handlers: baseHandlers({
    projects,
    sessions: [devThread, ...backgroundThreads],
    views: {
      "s-dev": [
        snapshot({
          session: devThread,
          messages: [
            userText(
              "s-dev",
              "The API server crashed in one of the terminals. Get everything running again and tell me where to look.",
              -6,
            ),
            ...terminalTurn.messages,
            assistantText(
              "s-dev",
              "The app runs at http://localhost:5173/ and Storybook at http://localhost:6006/. Terminal #3 had exited with an error, so I restarted it; the API listens on http://localhost:8787/ again.",
              -4,
            ),
            turnResult("s-dev", -4, 41_000),
          ],
          toolCalls: terminalTurn.toolCalls,
          contextUsed: 22_000,
        }),
      ],
    },
  }),
}
