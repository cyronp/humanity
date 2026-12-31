import { type CheckRun, type ChecksResult, PATCH_TOOL } from "@humanity/contracts"
import { setChecksState } from "@/features/session/checks"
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
} from "../fixtures.ts"
import { value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { ACME, acme, backgroundThreads, billing } from "./world.ts"

const ID = "s-turn"

const thread = session({
  id: ID,
  projectId: ACME,
  title: "Fix the 7 day report range",
  branch: "humanity/51b0-reports-range",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-turn",
  updatedAt: at(-1),
})

const steps = toolTurn(
  ID,
  [
    {
      id: "t1",
      name: "Read",
      input: { file_path: "src/reports/range.ts" },
      output: "export const rangeOf = (days: number, now: Date) => {",
    },
    {
      id: "t2",
      name: "Edit",
      input: {
        file_path: "src/reports/range.ts",
        old_string: "const end = now",
        new_string: "const end = endOfDay(now)",
      },
      output: "The file src/reports/range.ts has been updated.",
    },
    {
      id: "t3",
      name: "Bash",
      input: { command: "npx vitest run src/reports" },
      output: " Test Files  2 passed (2)\n      Tests  24 passed (24)",
    },
    {
      id: "t4",
      name: "mcp__humanity__run_checks",
      input: { suite: "test" },
      output: "test passed in 8.7s: `npx vitest run --changed`",
    },
  ],
  -4,
)

const REPLY = [
  "The range now ends at the end of today, so the last day is no longer cut off:",
  [
    "```ts",
    "export const rangeOf = (days: number, now: Date) => {",
    "  const start = startOfDay(subDays(now, days - 1))",
    "  const end = endOfDay(now)",
    "  return { start, end, days }",
    "}",
    "```",
  ].join("\n"),
  "To check it yourself:",
  "```bash\nnpx vitest run src/reports/range.test.ts\n```",
].join("\n\n")

const results: ReadonlyArray<ChecksResult> = [
  {
    suite: "test",
    terminalId: "term-test",
    command: "npx vitest run --changed",
    outcome: "passed",
    exitCode: 0,
    durationMs: 8_700,
    output: "",
  },
]

const failing = results.map((each) => ({
  ...each,
  outcome: "failed" as const,
  exitCode: 1,
  output:
    " FAIL  src/reports/range.test.ts\nAssertionError: expected '2026-12-13' to be '2026-12-14'",
}))

const changed = [
  fileDiff(
    "src/reports/range.ts",
    "export const rangeOf = (days: number, now: Date) => {\n  const end = now\n}\n",
    "export const rangeOf = (days: number, now: Date) => {\n  const end = endOfDay(now)\n}\n",
  ),
  fileDiff(
    "src/reports/range.test.ts",
    "it('ends today', () => {\n  expect(rangeOf(7, now).end).toEqual(now)\n  expect(days).toBe(7)\n})\n",
    "it('ends today', () => {\n  const { end } = rangeOf(7, now)\n  expect(end).toEqual(endOfDay(now))\n  expect(end.getHours()).toBe(23)\n  expect(range.days).toBe(7)\n})\n",
  ),
]

const run = (id: string, minutes: number, of: ReadonlyArray<ChecksResult>): CheckRun => ({
  id,
  messageId: null,
  trigger: id === "run-1" ? "agent" : "human",
  startedAt: at(minutes),
  endedAt: at(minutes),
  state: "completed",
  revision: { head: "4be1c20d9f", fingerprint: id },
  freshness: "current",
  suites: of.map((result) => ({ name: result.suite, definitionChanged: false, result })),
})

const done = turnResult(ID, -2, 81_000)
const answered = turnResult(ID, -0.5, 6_000)

const chat = (more: {
  readonly open?: boolean
  readonly answered?: boolean
  readonly failed?: boolean
}): Scenario => ({
  path: `/projects/p-acme/sessions/${ID}`,
  ...(more.open === true && {
    storage: { "humanity.preferences": JSON.stringify({ expandToolCalls: true }) },
  }),
  handlers: baseHandlers({
    projects: [
      {
        ...acme,
        settings: {
          ...acme.settings,
          autoVerify: true,
          checks: [{ name: "test", command: "npx vitest run --changed", autoRun: true }],
        },
      },
      billing,
    ],
    sessions: [thread, ...backgroundThreads],
    publication: { branch: "humanity/51b0-reports-range", upstream: null, uncommitted: 2 },
    diffs: { [ID]: changed },
    turnFiles: changed,
    extra: {
      "Sessions.proofOfWork": () =>
        value({
          checkedAt: at(-0.1),
          runs: [
            run("run-2", -0.5, more.failed === true ? failing : results),
            run("run-1", -3, failing),
          ],
          requirements: [],
        }),
    },
    views: {
      [ID]: [
        snapshot({
          session: thread,
          messages: [
            userText(ID, "The 7 day report cuts off the last day. Fix it.", -5),
            ...steps.messages,
            assistantText(ID, REPLY, -2.2),
            done,
            ...(more.answered === true
              ? [
                  userText(ID, "Does it work across months?", -1),
                  assistantText(
                    ID,
                    "Yes. `subDays` crosses months, and the test covers March 1.",
                    -0.6,
                  ),
                  answered,
                ]
              : []),
          ],
          toolCalls: steps.toolCalls,
          turnChanges: [{ messageId: done.id, files: 2, additions: 5, deletions: 3 }],
          contextUsed: 41_000,
        }),
      ],
    },
  }),
  after: () =>
    setChecksState(ID, {
      _tag: "done",
      results: more.failed === true ? failing : results,
    }),
})

const BLOCKS = [
  "Three ranges, and where each one ends:",
  "| Range | Start | End |\n| --- | --- | --- |\n| 7 days | Dec 8 | Dec 14 |\n| 30 days | Nov 15 | Dec 14 |\n| 90 days | Sep 16 | Dec 14 |",
  "```mermaid\nflowchart LR\n  Picker --> rangeOf --> Query --> Chart\n```",
  "```\nsrc/reports\n  range.ts\n  range.test.ts\n```",
  "```powershell\n$env:TZ = 'UTC'\nnpx vitest run src/reports\nnpx tsc --noEmit\n```",
  '```json\n{ "days": 7 }\n```',
].join("\n\n")

const patch = toolTurn(
  ID,
  [
    {
      id: "p1",
      name: PATCH_TOOL,
      input: {
        changes: [
          {
            path: "src/reports/range.ts",
            kind: "update",
            diff: "@@ -2,3 +2,3 @@\n export const rangeOf = (days: number, now: Date) => {\n-  const end = now\n+  const end = endOfDay(now)\n   return { end, days }\n",
          },
          { path: "src/reports/days.ts", kind: "add", diff: "export const DAYS = [7, 30, 90]\n" },
        ],
      },
      output: "",
    },
    {
      id: "p2",
      name: "Bash",
      input: { command: "npm test" },
      output: "FAIL src/reports/range.test.ts",
      status: "failed",
    },
  ],
  -4,
)

const { after: _after, ...opened } = chat({ open: true })

const blocks: Scenario = {
  ...opened,
  handlers: baseHandlers({
    projects: [acme, billing],
    sessions: [thread, ...backgroundThreads],
    views: {
      [ID]: [
        snapshot({
          session: thread,
          messages: [
            userText(ID, "What does each range cover?\n\n```ts\nrangeOf(7, new Date())\n```", -5),
            ...patch.messages,
            assistantText(ID, BLOCKS, -2.2),
            done,
          ],
          toolCalls: patch.toolCalls,
        }),
      ],
    },
  }),
}

export const chatTurnScenarios: Readonly<Record<string, Scenario>> = {
  "chat-turn": chat({}),
  "chat-turn-open": chat({ open: true }),
  "chat-turn-answered": chat({ answered: true }),
  "chat-turn-failed": chat({ failed: true }),
  "chat-blocks": blocks,
}
