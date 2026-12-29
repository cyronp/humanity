import { type FileDiff, type Session, type SessionEvent } from "@humanity/contracts"
import {
  assistantText,
  at,
  fileDiff,
  message,
  project,
  type Scenario,
  session,
  snapshot,
  userText,
} from "../fixtures.ts"
import { type MockHandlers, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"

const ACME = "p-acme"
const PROMPT = "Let the reports page pick its date range. Keep it under 90 days."
const TITLE = "Let the reports page pick its date range"

const BEFORE = "export const rangeOf = (days: number) => {\n  return last(days)\n}\n"
const PAGE = "const range = rangeOf(7)\n\nexport const Page = () => <Chart range={range} />\n"

const run = (id: string, minute: number, more: Partial<Session>): Session =>
  session({
    projectId: ACME,
    groupId: "group-1",
    title: `${TITLE} · ${more.model ?? "default"}`,
    branch: `humanity/${id}-reports-range`,
    inWorktree: true,
    worktreePath: `C:/Users/dev/.humanity/worktrees/p-acme/${id}`,
    createdAt: at(-9 + minute / 100),
    updatedAt: at(-1),
    ...(more as object),
    id,
  })

export const RUNS: ReadonlyArray<Session> = [
  run("s-opus", 1, { model: "opus" }),
  run("s-sonnet", 2, { model: "sonnet" }),
  run("s-codex", 3, { model: "gpt-5.5-codex", provider: "codex" }),
]

const ANSWERS: Readonly<Record<string, string>> = {
  "s-opus":
    "The reports page now has a range picker: 7, 30 or 90 days. Longer ranges are cut to 90 days in one place, so the chart and the export always agree.",
  "s-sonnet":
    "Added a drop-down with 7, 30 and 90 days to the reports page. Ranges over 90 days are cut to 90.",
  "s-codex":
    "I moved date ranges into a class of their own and added a menu that uses it. I also added a test for the 90-day limit.",
}

const DIFFS: Readonly<Record<string, ReadonlyArray<FileDiff>>> = {
  "s-opus": [
    fileDiff(
      "src/reports/range.ts",
      BEFORE,
      "export const rangeOf = (days: number) => {\n  const kept = Math.min(days, MAX_DAYS)\n  return { days: kept, end: startOfDay(now()) }\n}\n",
    ),
    fileDiff("src/reports/ReportsPage.tsx", PAGE, PAGE.replace("rangeOf(7)", "rangeOf(days)")),
  ],
  "s-sonnet": [
    fileDiff(
      "src/reports/range.ts",
      BEFORE,
      BEFORE.replace("last(days)", "last(days > 90 ? 90 : days)"),
    ),
  ],
  "s-codex": [
    fileDiff(
      "src/reports/range.ts",
      BEFORE,
      "export class DateRange {\n  constructor(readonly days: number) {}\n  clamp() { return Math.min(this.days, 90) }\n}\n",
    ),
    fileDiff(
      "src/reports/range.test.ts",
      "",
      "it('cuts a range', () => {\n  expect(new DateRange(120).clamp()).toBe(90)\n})\n",
    ),
  ],
}

const SPENT: Readonly<Record<string, { readonly ms: number; readonly costUsd: number | null }>> = {
  "s-opus": { ms: 192_000, costUsd: 0.42 },
  "s-sonnet": { ms: 100_000, costUsd: 0.11 },
  "s-codex": { ms: 245_000, costUsd: null },
}

const talk = (each: Session, long: boolean): ReadonlyArray<SessionEvent> => [
  snapshot({
    session: each,
    messages: [
      userText(each.id, PROMPT, -9),
      ...(each.status === "running"
        ? []
        : [
            assistantText(
              each.id,
              Array.from({ length: long ? 14 : 1 }, () => ANSWERS[each.id] ?? "").join("\n\n"),
              -5,
            ),
            message(
              each.id,
              {
                _tag: "result",
                subtype: "success",
                isError: false,
                text: null,
                durationMs: SPENT[each.id]?.ms ?? 0,
                numTurns: 1,
                costUsd: SPENT[each.id]?.costUsd ?? 0,
                usage: {
                  inputTokens: 4000,
                  outputTokens: 2000,
                  cacheReadTokens: 46_000,
                  cacheCreationTokens: 0,
                },
              },
              -5,
            ),
          ]),
    ],
    contextUsed: 52_000,
  }),
]

const comparison = (runs: ReadonlyArray<Session>): MockHandlers => ({
  "Sessions.compareGroup": () =>
    value({
      groupId: "group-1",
      base: "abc1234",
      arena: {
        baseBranch: "main",
        suites: [
          { name: "test", command: "npm test", definitionChanged: false },
          { name: "typecheck", command: "npm run typecheck", definitionChanged: false },
        ],
        baseline: {
          state: "completed",
          startedAt: at(-9),
          endedAt: at(-8),
          results: [
            {
              suite: "test",
              terminalId: null,
              command: "npm test",
              outcome: "failed",
              exitCode: 1,
              durationMs: 1800,
              output: "FAIL range.test.ts: expected 90",
            },
            {
              suite: "typecheck",
              terminalId: null,
              command: "npm run typecheck",
              outcome: "passed",
              exitCode: 0,
              durationMs: 900,
              output: "",
            },
          ],
          error: null,
        },
        differences: [],
        decision: null,
      },
      runs: runs.map((each) => ({
        session: each,
        diff: each.status === "ended" ? null : { base: "abc1234", files: DIFFS[each.id] ?? [] },
        amount: {
          turns: 1,
          inputTokens: 4000,
          outputTokens: 2000,
          cacheReadTokens: 46_000,
          cacheCreationTokens: 0,
          costUsd: SPENT[each.id]?.costUsd ?? null,
        },
        workingMs: SPENT[each.id]?.ms ?? 0,
        lastMessage: ANSWERS[each.id] ?? null,
        evaluation:
          each.status === "running" || each.status === "waiting_for_human"
            ? null
            : {
                state: "completed",
                comparability: "comparable",
                comparabilityNote: null,
                freshness: "current",
                baselineTestsPreserved: true,
                tamperedPaths: [],
                startedAt: at(-5),
                endedAt: at(-4),
                suites: [
                  {
                    suite: "test",
                    baselineOutcome: "failed",
                    candidate: {
                      suite: "test",
                      terminalId: null,
                      command: "npm test",
                      outcome: each.id === "s-sonnet" ? "failed" : "passed",
                      exitCode: each.id === "s-sonnet" ? 1 : 0,
                      durationMs: 1400,
                      output: each.id === "s-sonnet" ? "FAIL range.test.ts" : "All tests passed",
                    },
                    comparison: each.id === "s-sonnet" ? "preexisting" : "fixed",
                  },
                  {
                    suite: "typecheck",
                    baselineOutcome: "passed",
                    candidate: {
                      suite: "typecheck",
                      terminalId: null,
                      command: "npm run typecheck",
                      outcome: "passed",
                      exitCode: 0,
                      durationMs: 850,
                      output: "",
                    },
                    comparison: "passed",
                  },
                ],
                error: null,
              },
      })),
    }),
  "Sessions.verifyArena": () => value({ groupId: "group-1", base: "abc1234", runs: [] }),
  "Sessions.keepArenaRun": () => value({ groupId: "group-1", base: "abc1234", runs: [] }),
  "Sessions.end": (payload: { readonly sessionId: string }) =>
    value({ ...runs.find(({ id }) => id === payload.sessionId), status: "ended" }),
  "Sessions.rename": (payload: { readonly sessionId: string }) =>
    value(runs.find(({ id }) => id === payload.sessionId)),
  "Sessions.setArchived": (payload: { readonly sessionId: string }) =>
    value(runs.find(({ id }) => id === payload.sessionId)),
  "Sessions.delete": () => value(undefined),
})

const comparing = (runs: ReadonlyArray<Session>, long = false): Scenario => ({
  path: "/projects/p-acme/sessions/s-opus",
  handlers: baseHandlers({
    projects: [project({ id: ACME })],
    sessions: [
      ...runs,
      session({ id: "s-other", projectId: ACME, title: "Fix the chart tooltip" }),
    ],
    views: Object.fromEntries(runs.map((each) => [each.id, talk(each, long)])),
    extra: comparison(runs),
  }),
})

const withStatus = (statuses: Readonly<Record<string, Session["status"]>>) =>
  RUNS.map((each) => ({ ...each, status: statuses[each.id] ?? each.status }))

export const compareRuns = comparing(RUNS)
export const compareRunsLong = comparing(RUNS, true)
export const compareRunsWorking = comparing(
  withStatus({ "s-codex": "running", "s-sonnet": "waiting_for_human" }),
)
export const compareRunsKept = comparing(
  withStatus({ "s-codex": "ended", "s-sonnet": "ended" }).map((each) =>
    each.id === "s-opus" ? { ...each, title: TITLE } : each,
  ),
)
