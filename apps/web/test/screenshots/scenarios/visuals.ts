import {
  assistantText,
  at,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  type ToolStep,
  turnResult,
  userText,
} from "../fixtures.ts"
import { baseHandlers } from "./base.ts"
import { ACME, backgroundThreads, projects } from "./world.ts"

const thread = session({
  id: "s-visuals",
  projectId: ACME,
  title: "Speed up the reports page",
  branch: "humanity/2c1e-reports-speed",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-visuals",
  status: "idle",
  updatedAt: at(0),
})

const shown = (id: string, tool: string, input: unknown): ToolStep => ({
  id,
  name: `mcp__humanity__${tool}`,
  input,
  output: "The human sees it here.",
})

const steps = (list: ReadonlyArray<ToolStep>, minute: number) => toolTurn(thread.id, list, minute)

const measured = steps(
  [
    {
      id: "vi-1",
      name: "Bash",
      input: { command: "npm run bench -- reports", description: "Measure the reports page" },
      output: "reports: 12 runs, p50 412 ms, p95 890 ms",
    },
    {
      id: "vi-2",
      name: "Read",
      input: { file_path: "bench/history.json" },
      output: "[]",
    },
  ],
  -20,
)

const numbers = steps(
  [
    shown("vi-3", "show_numbers", {
      title: "Reports page, before and after",
      numbers: [
        { label: "First load", value: 412, before: 980, unit: "ms", better: "lower" },
        { label: "Bundle", value: 218.4, before: 341, unit: "kB", better: "lower" },
        { label: "Test coverage", value: 84, before: 81.5, unit: "%", better: "higher" },
        { label: "Queries per view", value: 7, before: 6, better: "lower" },
      ],
      source: "npm run bench, 12 runs on this machine",
    }),
  ],
  -18,
)

const trend = steps(
  [
    shown("vi-4", "show_chart", {
      title: "First load over the last ten commits",
      type: "line",
      labels: ["a1f", "b20", "c3e", "d41", "e5a", "f66", "071", "18c", "29d", "3ae"],
      series: [
        { name: "p95", values: [1890, 1910, 1874, 1902, 1650, 1420, 1388, 1105, 930, 890] },
        { name: "p50", values: [980, 992, 975, 984, 860, 700, 690, 520, 431, 412] },
      ],
      unit: "ms",
      source: "bench/history.json",
    }),
  ],
  -17,
)

const packages = steps(
  [
    shown("vi-5", "show_chart", {
      title: "What the reports page still ships",
      type: "bar",
      labels: [
        "recharts",
        "date-fns/locale",
        "@acme/table-kit",
        "app code",
        "zod",
        "small packages together",
      ],
      series: [{ name: "Gzipped size", values: [96.2, 41.7, 33.1, 24.9, 14.2, 8.3] }],
      unit: "kB",
      source: "npm run build -- --analyze",
    }),
    shown("vi-6", "show_chart", {
      title: "Slow queries per day",
      type: "bar",
      labels: ["Mon", "Tue", "Wed", "Thu", "Fri"],
      series: [{ name: "Slow queries", values: [42, 38, 51, 12, 9] }],
      source: "logs/db-slow.log",
    }),
    shown("vi-7", "show_chart", {
      title: "Memory while exporting",
      type: "area",
      labels: ["0 s", "5 s", "10 s", "15 s", "20 s", "25 s", "30 s"],
      series: [{ name: "Heap", values: [82, 140, 266, 310, 305, 180, 94] }],
      unit: "MB",
      source: "node --heap-prof",
    }),
  ],
  -16,
)

const choice = steps(
  [
    shown("vi-8", "show_comparison", {
      title: "Where to cache the report totals",
      options: ["SQLite table", "Redis", "In memory"],
      rows: [
        { label: "Survives a restart", values: ["Yes", "Yes", "No"] },
        { label: "New service to run", values: ["No", "Yes", "No"] },
        { label: "Read time", values: ["about 1 ms", "about 0.4 ms", "under 0.1 ms"] },
        {
          label: "Work",
          values: ["One migration", "Client, config and deploy", "A few lines, lost on deploy"],
        },
      ],
      recommended: "SQLite table",
      reason: "It keeps the totals across deploys and adds nothing new to run.",
    }),
  ],
  -14,
)

const plan = steps(
  [
    shown("vi-9", "show_timeline", {
      title: "Rolling it out",
      steps: [
        {
          title: "Lazy load the chart",
          status: "done",
          when: "today",
          detail: "Saves 96 kB on first load.",
        },
        { title: "Cache the totals", status: "done", when: "today" },
        {
          title: "Backfill the last 90 days",
          status: "current",
          when: "about 20 min",
          detail: "Runs in batches of 500 rows, safe to stop.",
        },
        { title: "Turn on the new page for everyone", status: "blocked", detail: "Needs your OK." },
        { title: "Drop the old endpoint", status: "next", when: "next release" },
      ],
    }),
  ],
  -12,
)

const messages = [
  userText(thread.id, "How much faster is the reports page now, and what is left to do?", -21),
  ...measured.messages,
  assistantText(thread.id, "First load went from 980 ms to 412 ms.", -19),
  ...numbers.messages,
  assistantText(thread.id, "Most of the gain came from the last four commits.", -17.5),
  ...trend.messages,
  ...packages.messages,
  assistantText(thread.id, "The totals still need a home. I would keep them in SQLite.", -15),
  ...choice.messages,
  ...plan.messages,
  assistantText(thread.id, "Should I turn the page on for everyone once the backfill ends?", -11),
  turnResult(thread.id, -10),
]

const toolCalls = [measured, numbers, trend, packages, choice, plan].flatMap(
  (turn) => turn.toolCalls,
)

export const chatVisuals: Scenario = {
  path: "/projects/p-acme/sessions/s-visuals",
  handlers: baseHandlers({
    projects,
    sessions: [thread, ...backgroundThreads],
    views: {
      "s-visuals": [snapshot({ session: thread, messages, toolCalls, contextUsed: 62_000 })],
    },
  }),
}
