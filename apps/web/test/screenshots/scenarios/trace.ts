import {
  type AssistantBlock,
  type ChatMessage,
  RESTART_NOTICE,
  type Session,
  type ThreadGoal,
  type ToolCall,
} from "@humanity/contracts"
import {
  assistantText,
  at,
  message,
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

const WORKTREE = "C:/Users/dev/.humanity/worktrees/p-acme/s-trace"

const thread = session({
  id: "s-trace",
  projectId: ACME,
  title: "Clamp the report range and cover it with tests",
  branch: "humanity/7d2e-report-range",
  inWorktree: true,
  worktreePath: WORKTREE,
  status: "running",
  updatedAt: at(0),
})

const says = (block: AssistantBlock, minute: number, parentToolUseId: string | null = null) =>
  message(thread.id, { _tag: "assistant", blocks: [block], parentToolUseId }, minute)

const thinks = (text: string, minute: number) => says({ _tag: "thinking", text }, minute)
const notes = (text: string, minute: number) => says({ _tag: "text", text }, minute)

const file = (path: string) => `${WORKTREE}/${path}`

const nestedUnder = (parent: string, messages: ReadonlyArray<ChatMessage>) =>
  messages.map((each) =>
    each.content._tag === "assistant" || each.content._tag === "tool_results"
      ? { ...each, content: { ...each.content, parentToolUseId: parent } }
      : each,
  )

const PASSED = [
  "\u001b[32m✓\u001b[39m src/reports/range.test.ts (6 tests) 41ms",
  "\u001b[32m✓\u001b[39m src/auth/requireAuth.test.ts (4 tests) 28ms",
  "",
  "Test Files  2 passed (2)",
  "     Tests  10 passed (10)",
].join("\n")

const FAILED = [
  "\u001b[31mFAIL\u001b[39m src/reports/range.test.ts > rangeOf > clamps to 90 days",
  "AssertionError: expected 365 to be 90",
  "  at src/reports/range.test.ts:14:22",
].join("\n")

const steps = (list: ReadonlyArray<ToolStep>, minute: number) => toolTurn(thread.id, list, minute)

const looked = steps(
  [
    {
      id: "tr-1",
      name: "Read",
      input: { file_path: file("src/reports/range.ts") },
      output:
        '1\timport { MAX_DAYS } from "./limits"\n2\t\n3\texport const rangeOf = (days: number) => {\n4\t  const end = new Date()\n5\t  return { start: before(end, days), end }\n6\t}',
    },
    {
      id: "tr-2",
      name: "Read",
      input: { file_path: file("src/reports/ReportsPage.tsx"), offset: 40, limit: 60 },
      output: "40\texport function ReportsPage() {",
    },
    {
      id: "tr-3",
      name: "Grep",
      input: { pattern: "rangeOf\\(", path: file("src") },
      output:
        "src/reports/range.ts\nsrc/reports/ReportsPage.tsx\nsrc/reports/csv.ts\nsrc/server/routes/reports.ts",
    },
  ],
  -14,
)

const helper = steps(
  [
    {
      id: "tr-4",
      name: "Task",
      input: {
        subagent_type: "Explore",
        description: "Find every caller that passes days",
        prompt: "List each caller of rangeOf and where its days come from.",
      },
      output: "Three callers. Only the CSV export takes `days` from the URL without checking it.",
    },
  ],
  -13,
)
const helperWork = steps(
  [
    {
      id: "tr-4a",
      name: "Grep",
      input: { pattern: "searchParams.get\\(.days", path: file("src") },
      output: "src/reports/csv.ts",
    },
    {
      id: "tr-4b",
      name: "Read",
      input: { file_path: file("src/reports/csv.ts") },
      output: "1\texport const csv = ...",
    },
  ],
  -12.8,
)

const edited = steps(
  [
    {
      id: "tr-5",
      name: "Edit",
      input: {
        file_path: file("src/reports/range.ts"),
        old_string: "  const end = new Date()",
        new_string:
          "  const span = Math.min(Math.max(days, MIN_DAYS), MAX_DAYS)\n  const end = new Date()",
      },
      output: "The file was updated.",
    },
    {
      id: "tr-6",
      name: "Write",
      input: {
        file_path: file("src/reports/range.test.ts"),
        content: 'import { rangeOf } from "./range"\n\nit("clamps to 90 days", () => {})\n',
      },
      output: "The file was created.",
    },
  ],
  -12,
)

const failed = steps(
  [
    {
      id: "tr-7",
      name: "Bash",
      input: { command: "npm test -- src/reports", description: "Run the reports tests" },
      output: FAILED,
      status: "failed",
    },
    {
      id: "tr-8",
      name: "Bash",
      input: { command: "git diff --stat", description: "See what changed" },
      output: " src/reports/range.ts | 3 ++-",
    },
  ],
  -11,
)

const fixed = steps(
  [
    {
      id: "tr-9",
      name: "Edit",
      input: {
        file_path: file("src/reports/range.ts"),
        old_string: "before(end, days)",
        new_string: "before(end, span)",
      },
      output: "The file was updated.",
    },
    {
      id: "tr-10",
      name: "Bash",
      input: {
        command: "npm test -- src/reports src/auth",
        description: "Run the reports and auth tests",
      },
      output: PASSED,
    },
    {
      id: "tr-11",
      name: "mcp__linear__get_issue",
      input: { id: "ACME-482" },
      output: '{ "id": "ACME-482", "state": "In progress" }',
    },
  ],
  -10,
)

const now = steps(
  [
    {
      id: "tr-20",
      name: "Read",
      input: { file_path: file("src/reports/csv.ts") },
      output: "1\texport const csv = ...",
    },
    {
      id: "tr-21",
      name: "Grep",
      input: { pattern: "days", path: file("src/reports/csv.ts") },
      output: "src/reports/csv.ts",
    },
    {
      id: "tr-22",
      name: "Edit",
      input: {
        file_path: file("src/reports/csv.ts"),
        old_string: 'Number(url.searchParams.get("days"))',
        new_string: 'rangeOf(Number(url.searchParams.get("days"))).span',
      },
      output: "The file was updated.",
    },
    {
      id: "tr-23",
      name: "Bash",
      input: { command: "npm test -- src/reports", description: "Run the reports tests" },
      status: "running",
    },
  ],
  -1.2,
)

const messages: ReadonlyArray<ChatMessage> = [
  userText(thread.id, "Clamp the report range to 1–90 days and cover it with tests.", -14.4),
  message(
    thread.id,
    {
      _tag: "system_init",
      model: "claude-opus-5-5",
      tools: ["Read", "Grep", "Edit", "Write", "Bash", "Task"],
      skills: ["release-notes", "react-perf"],
      mcpServers: [{ name: "linear", status: "connected" }],
    },
    -14.3,
  ),
  thinks(
    "The range helper is probably where the clamp belongs, so every caller gets it. I should check who calls it before I change what it returns.",
    -14.2,
  ),
  notes("I'll look at the range helper and everything that calls it.", -14.1),
  ...looked.messages,
  ...helper.messages,
  ...nestedUnder("tr-4", helperWork.messages),
  notes(
    "All callers go through `rangeOf`, so the clamp goes there. I'll write the test first.",
    -12.2,
  ),
  ...edited.messages,
  ...failed.messages,
  thinks("The start date still uses the raw days. It has to use the clamped span.", -10.4),
  ...fixed.messages,
  assistantText(
    thread.id,
    [
      "The report range is now clamped to 1–90 days, and it's covered by tests.",
      "",
      "- `src/reports/range.ts` clamps `days` before it computes the start date.",
      "- `src/reports/range.test.ts` covers 0, 1, 90 and 365 days.",
      "",
      "All 10 tests pass. The CSV export reads `days` straight from the URL; want me to clamp it too?",
    ].join("\n"),
    -9,
  ),
  turnResult(thread.id, -8.8, 312_000),
  userText(thread.id, "Yes, clamp the CSV export too.", -1.6),
  notes("I'll reuse the helper so both stay the same.", -1.4),
  ...now.messages,
]

const toolCalls: ReadonlyArray<ToolCall> = [
  looked,
  helper,
  helperWork,
  edited,
  failed,
  fixed,
  now,
].flatMap((each) => each.toolCalls)

const teamGoal: ThreadGoal = {
  spec: {
    objective: "Clamp every report range to 90 days, in the page, the CSV export and the API.",
    maxTurns: 10,
    delegate: true,
    checks: false,
  },
  turns: 3,
  status: "waiting",
}
const teamLead = { ...thread, status: "idle" as const, goal: teamGoal.status }
const teamMember = (id: string, title: string, rest: Partial<Session>): Session => ({
  ...session({ id, projectId: ACME, title }),
  parentId: thread.id,
  relation: "opened",
  ...rest,
})

export const delegatedTrace: Scenario = {
  path: "/projects/p-acme/sessions/s-trace",
  handlers: baseHandlers({
    projects,
    sessions: [
      teamLead,
      teamMember("s-team-docs", "Changelog and docs", {
        status: "idle",
        createdAt: at(-1),
        startsAfter: {
          queuedId: "q-docs",
          threads: ["s-range", "s-export"],
        },
      }),
      teamMember("s-api", "API route limits", {
        status: "interrupted",
        provider: "kiro",
        createdAt: at(-2),
      }),
      {
        ...thread,
        id: session({ id: "s-range", projectId: ACME, title: "Range helper" }).id,
        title: "Range helper",
        parentId: thread.id,
        relation: "opened",
        status: "idle",
      },
      {
        ...thread,
        id: session({ id: "s-export", projectId: ACME, title: "CSV export" }).id,
        title: "CSV export",
        parentId: thread.id,
        relation: "opened",
        provider: "codex",
      },
      ...backgroundThreads,
    ],
    views: {
      "s-trace": [
        snapshot({
          session: teamLead,
          goal: teamGoal,
          messages: [
            userText(thread.id, teamGoal.spec.objective, -14.4),
            ...looked.messages,
            notes(
              "The page, the export and the API each go to an agent of their own. The docs follow once the code is settled.\n\nGOAL_CONTINUE",
              -0.6,
            ),
            turnResult(thread.id, -0.5, 312_000),
          ],
          toolCalls: looked.toolCalls,
          contextUsed: 48_000,
        }),
      ],
    },
  }),
}

const cutOff = { ...thread, status: "interrupted" as const }

export const restartedTrace: Scenario = {
  path: "/projects/p-acme/sessions/s-trace",
  handlers: baseHandlers({
    projects,
    sessions: [cutOff, ...backgroundThreads],
    views: {
      "s-trace": [
        snapshot({
          session: cutOff,
          messages: [
            ...messages,
            message(thread.id, { _tag: "notice", level: "warning", text: RESTART_NOTICE }, -0.4),
          ],
          toolCalls,
          contextUsed: 48_000,
        }),
      ],
    },
  }),
}

export const agentTrace: Scenario = {
  path: "/projects/p-acme/sessions/s-trace",
  handlers: baseHandlers({
    projects,
    sessions: [thread, ...backgroundThreads],
    views: {
      "s-trace": [snapshot({ session: thread, messages, toolCalls, contextUsed: 48_000 })],
    },
  }),
}

const stopped = steps(
  [
    {
      id: "tr-30",
      name: "Bash",
      input: { command: "npm run build && npx playwright test --project=chromium --grep reports" },
      status: "running",
    },
  ],
  -6,
)

const resumed = steps(
  [
    {
      id: "tr-31",
      name: "Read",
      input: { file_path: file("tests/e2e/reports.spec.ts") },
      output: '1\timport { test } from "@playwright/test"',
    },
  ],
  -1,
)

export const agentTraceThinking: Scenario = {
  path: "/projects/p-acme/sessions/s-trace",
  handlers: baseHandlers({
    projects,
    sessions: [thread, ...backgroundThreads],
    views: {
      "s-trace": [
        snapshot({
          session: thread,
          messages: [
            userText(thread.id, "Run the browser tests for reports.", -6.2),
            ...stopped.messages,
            message(
              thread.id,
              {
                _tag: "result",
                subtype: "error_during_execution",
                isError: true,
                text: null,
                durationMs: 48_000,
                numTurns: 1,
                costUsd: 0,
                usage: {
                  inputTokens: 0,
                  outputTokens: 0,
                  cacheReadTokens: 0,
                  cacheCreationTokens: 0,
                },
              },
              -5.2,
            ),
            userText(thread.id, "Skip the build, the dev server is already up.", -1.4),
            ...resumed.messages,
            thinks(
              "**Finding the right server**\n\nThe spec reads its URL from an environment variable.",
              -0.4,
            ),
          ],
          toolCalls: [...stopped.toolCalls, ...resumed.toolCalls],
          contextUsed: 21_000,
        }),
      ],
    },
  }),
}
