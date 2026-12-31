import type { ChecksResult, Project, ProofOfWork } from "@humanity/contracts"
import { value } from "../mockSocket.ts"
import { openSettings } from "@/features/settings/settings"
import { setChecksState } from "@/features/session/checks"
import {
  assistantText,
  at,
  confirmationApproval,
  fileDiff,
  message,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  turnResult,
  userText,
  openTools,
} from "../fixtures.ts"
import { baseHandlers } from "./base.ts"
import { ACME, acme, backgroundThreads, billing } from "./world.ts"

const checkedAcme: Project = {
  ...acme,
  settings: {
    ...acme.settings,
    setupScript: "npm ci\ncp ../.env.local .env.local",
    autoVerify: true,
    checks: [
      { name: "typecheck", command: "npm run typecheck", autoRun: true },
      { name: "lint", command: "npm run lint -- --max-warnings=0", autoRun: true },
      { name: "test", command: "npx vitest run --changed", autoRun: true },
      { name: "e2e", command: "npx playwright test --project=chromium", autoRun: false },
    ],
  },
}

const projectsWithChecks = [checkedAcme, billing]

const result = (overrides: Partial<ChecksResult> & { readonly suite: string }): ChecksResult => ({
  terminalId: `term-${overrides.suite}`,
  command: overrides.suite,
  outcome: "passed",
  exitCode: 0,
  durationMs: 4_000,
  output: "",
  ...overrides,
})

const autoResults: ReadonlyArray<ChecksResult> = [
  result({ suite: "typecheck", command: "npm run typecheck", durationMs: 11_800 }),
  result({
    suite: "lint",
    command: "npm run lint -- --max-warnings=0",
    durationMs: 6_400,
  }),
  result({
    suite: "test",
    command: "npx vitest run --changed",
    outcome: "failed",
    exitCode: 1,
    durationMs: 9_200,
    output: [
      " FAIL  src/reports/range.test.ts > rangeOf > keeps the last day in a 7 day range",
      "AssertionError: expected '2026-12-13' to be '2026-12-14'",
      " ❯ src/reports/range.test.ts:18:32",
      " Test Files  1 failed | 23 passed (24)",
    ].join("\n"),
  }),
]

const RANGE_BEFORE = `import { subDays } from "date-fns"

export const rangeOf = (days: number, now: Date) => {
  const start = subDays(now, days)
  const end = now
  return { start, end, days }
}
`

const RANGE_AFTER = `import { endOfDay, startOfDay, subDays } from "date-fns"

export const rangeOf = (days: number, now: Date) => {
  const start = startOfDay(subDays(now, days - 1))
  const end = endOfDay(now)
  return { start, end, days }
}
`

const verifyThread = session({
  id: "s-range",
  projectId: ACME,
  title: "Fix the off-by-one in the 7 day report range",
  branch: "humanity/51b0-reports-range",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-range",
  autonomy: "accept_edits",
  status: "idle",
  updatedAt: at(-1),
})

const firstTurn = toolTurn(
  "s-range",
  [
    {
      id: "r1",
      name: "Read",
      input: { file_path: "src/reports/range.ts" },
      output: "export const rangeOf = (days: number, now: Date) => {",
    },
    {
      id: "r2",
      name: "Edit",
      input: {
        file_path: "src/reports/range.ts",
        old_string: "const start = subDays(now, days)",
        new_string: "const start = startOfDay(subDays(now, days - 1))",
      },
      output: "The file src/reports/range.ts has been updated.",
    },
  ],
  -14,
)

const secondTurn = toolTurn(
  "s-range",
  [
    {
      id: "r3",
      name: "mcp__humanity__pr_status",
      input: {},
      output: [
        '#212 "Fix the 7 day report range" · open · humanity/51b0-reports-range → main',
        "https://github.com/acme/acme-dashboard/pull/212",
        "Reviews: maria-l: changes requested",
        "Checks: 2 passed, 1 FAILED",
        "  passed build",
        "  passed lint",
        "  FAILED unit-tests (1 failed)",
      ].join("\n"),
    },
    {
      id: "r4",
      name: "mcp__humanity__ci_logs",
      input: { check_name: "unit-tests" },
      output: [
        "The end of unit-tests's log, https://github.com/acme/acme-dashboard/actions/runs/9921/job/4410:",
        " FAIL  src/reports/range.test.ts > rangeOf > keeps the last day in a 7 day range",
        "AssertionError: expected '2026-12-13' to be '2026-12-14'",
        " ❯ src/reports/range.test.ts:18:32",
        " Test Files  1 failed | 23 passed (24)",
        "Error: Process completed with exit code 1.",
      ].join("\n"),
    },
    {
      id: "r5",
      name: "Edit",
      input: {
        file_path: "src/reports/range.ts",
        old_string: "const end = now",
        new_string: "const end = endOfDay(now)",
      },
      output: "The file src/reports/range.ts has been updated.",
    },
    {
      id: "r6",
      name: "mcp__humanity__run_checks",
      input: { suite: "test" },
      output: "test passed in 8.7s: `npx vitest run --changed`",
    },
  ],
  -6,
)

export const checksBarAndTurn: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  storage: {
    ...openTools("s-range", { tool: "git" }),
    "humanity.preferences": JSON.stringify({ expandToolCalls: true }),
  },
  handlers: baseHandlers({
    projects: projectsWithChecks,
    sessions: [verifyThread, ...backgroundThreads],
    extra: {
      "Sessions.proofOfWork": () =>
        value({
          checkedAt: at(0),
          requirements: [
            {
              id: "range",
              text: "The report includes today and six previous days",
              suite: "test",
              imageId: null,
              reviewedAt: null,
              review: "pending",
            },
          ],
          runs: [
            {
              id: "auto",
              startedAt: at(-12),
              endedAt: at(-11),
              trigger: "auto",
              state: "completed",
              revision: { head: "bcdef123", fingerprint: "fixture" },
              messageId: null,
              freshness: "current",
              suites: autoResults.map((item) => ({
                name: item.suite,
                result: item,
                definitionChanged: false,
              })),
            },
          ],
        } satisfies ProofOfWork),
    },
    publication: { branch: "humanity/51b0-reports-range", upstream: null, uncommitted: 2 },
    diffs: {
      "s-range": [
        fileDiff("src/reports/range.ts", RANGE_BEFORE, RANGE_AFTER),
        fileDiff(
          "src/reports/range.test.ts",
          'it("covers 7 days", () => {\n  expect(rangeOf(7, NOW).days).toBe(7)\n})\n',
          'it("covers 7 days", () => {\n  expect(rangeOf(7, NOW).days).toBe(7)\n})\n\nit("keeps the last day in a 7 day range", () => {\n  expect(rangeOf(7, NOW).end).toBe("2026-12-14")\n})\n',
        ),
      ],
    },
    views: {
      "s-range": [
        snapshot({
          session: verifyThread,
          messages: [
            userText(
              "s-range",
              "The 7 day report starts a day early. Fix the range so it covers today and the 6 days before.",
              -16,
            ),
            ...firstTurn.messages,
            assistantText(
              "s-range",
              "The range now starts at the beginning of the day 6 days ago, so it covers 7 calendar days.",
              -13,
            ),
            turnResult("s-range", -13, 64_000),
            message("s-range", { _tag: "checks", trigger: "auto", results: autoResults }, -12),
            userText(
              "s-range",
              "The test still fails here and on the PR. Check CI and fix it.",
              -8,
            ),
            ...secondTurn.messages,
            assistantText(
              "s-range",
              "CI failed on the same assertion: the end of the range was still `now`, so the last day was cut at the current time. It ends at the end of today now, and `test` passes locally. Maria's review asks for the same fix.",
              -5,
            ),
            turnResult("s-range", -5, 81_000),
          ],
          toolCalls: [...firstTurn.toolCalls, ...secondTurn.toolCalls],
          contextUsed: 61_000,
        }),
      ],
    },
  }),
  after: () => setChecksState("s-range", { _tag: "done", results: autoResults }),
}

export const projectChecksSettings: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  handlers: checksBarAndTurn.handlers,
  after: () => openSettings("projects", ACME),
}

const gateThread = session({
  id: "s-stripe",
  projectId: ACME,
  title: "Add Stripe test-mode checkout to the billing page",
  branch: "humanity/c7e4-stripe-checkout",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-stripe",
  autonomy: "auto",
  status: "waiting_for_human",
  updatedAt: at(-1),
})

const gateTurn = toolTurn(
  "s-stripe",
  [
    {
      id: "g1",
      name: "Write",
      input: {
        file_path: "src/billing/stripe.ts",
        content: 'export const stripe = new Stripe("sk_live_…")\n',
      },
      output: "File created successfully at: src/billing/stripe.ts",
    },
    {
      id: "g2",
      name: "mcp__humanity__run_checks",
      input: {},
      output: [
        "typecheck passed in 12.1s: `npm run typecheck`",
        "",
        "lint passed in 6.0s: `npm run lint -- --max-warnings=0`",
        "",
        "test passed in 10.4s: `npx vitest run --changed`",
      ].join("\n"),
    },
    {
      id: "g3",
      name: "mcp__humanity__scan_secrets",
      input: { scope: "uncommitted" },
      output: [
        "2 possible secrets in the uncommitted changes:",
        "- src/billing/stripe.ts:3 Stripe secret key: sk_live_51N…Qx9e",
        "- .env.local Sensitive file",
        "Move each value out of the code (an environment variable, an ignored file) before committing or pushing.",
      ].join("\n"),
    },
    {
      id: "g4",
      name: "mcp__humanity__pr_status",
      input: {},
      output:
        "This thread's branch has no pull request yet. pr_create opens one when the human asks for it.",
    },
  ],
  -4,
)

const commitConfirmation = confirmationApproval({
  id: "c-commit",
  sessionId: "s-stripe",
  toolUseId: "g5",
  toolName: "Bash",
  input: {
    command: 'git add -A && git commit -m "feat: add stripe test-mode checkout"',
    description: "Commit the Stripe checkout",
  },
})

const gatedCommit =
  commitConfirmation._tag === "confirmation"
    ? {
        ...commitConfirmation,
        confirmation: {
          ...commitConfirmation.confirmation,
          secrets: [
            {
              file: "src/billing/stripe.ts",
              line: 3,
              kind: "Stripe secret key",
              excerpt: "sk_live_51N…Qx9e",
            },
            { file: ".env.local", line: null, kind: "Sensitive file", excerpt: "" },
          ],
        },
      }
    : commitConfirmation

export const agentSecretGate: Scenario = {
  path: "/projects/p-acme/sessions/s-stripe",
  storage: { "humanity.preferences": JSON.stringify({ expandToolCalls: true }) },
  handlers: baseHandlers({
    projects: projectsWithChecks,
    sessions: [gateThread, ...backgroundThreads],
    publication: { branch: "humanity/c7e4-stripe-checkout", upstream: null, uncommitted: 4 },
    views: {
      "s-stripe": [
        snapshot({
          session: gateThread,
          messages: [
            userText(
              "s-stripe",
              "Add a Stripe test-mode checkout to /billing, run the checks and commit it.",
              -6,
            ),
            ...gateTurn.messages,
            assistantText(
              "s-stripe",
              "The checks pass. scan_secrets flags the key in `src/billing/stripe.ts`; I'll commit and you can decide.",
              -2,
            ),
          ],
          toolCalls: [...gateTurn.toolCalls, ...[]],
          approvals: [gatedCommit],
          contextUsed: 48_000,
        }),
      ],
    },
  }),
}
