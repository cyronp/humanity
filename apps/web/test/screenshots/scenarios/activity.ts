import type { DecisionRecord, UsageAmount, UsageReport } from "@humanity/contracts"
import { SecretsFound } from "@humanity/contracts"
import {
  assistantText,
  at,
  project,
  type Scenario,
  session,
  snapshot,
  turnResult,
  userText,
  openTools,
} from "../fixtures.ts"
import { failure, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { FILES, turnFiles } from "./crossPanel.ts"

const ACME = "p-acme"
const DAY = 24 * 60

const titles = [
  "Let the reports page pick its date range",
  "Move the billing emails to the new templates",
  "Speed up the nightly export",
  "Explain the retry queue",
  "Tidy the login errors",
  "Upgrade the date library",
  "Add a dark logo",
]

const threads = titles.map((title, index) =>
  session({
    id: `s-act-${index}`,
    projectId: index % 3 === 2 ? "p-docs" : ACME,
    title,
    branch: `humanity/act-${index}`,
    inWorktree: true,
    worktreePath: `C:/Users/dev/.humanity/worktrees/p-acme/act-${index}`,
    updatedAt: at(-index - 1),
  }),
)

const amount = (thousands: number, costUsd: number | null): UsageAmount => ({
  turns: Math.ceil(thousands / 40),
  inputTokens: thousands * 100,
  outputTokens: thousands * 50,
  cacheReadTokens: thousands * 800,
  cacheCreationTokens: thousands * 50,
  costUsd,
})

const PROVIDERS = ["claude-code", "kiro", "antigravity"] as const
const DAILY = [320, 0, 610, 480, 90, 730, 410]

const dayBefore = (days: number) => {
  const date = new Date(Date.now() - days * DAY * 60_000)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-")
}

const limit = (
  provider: "claude-code" | "codex",
  window: "five_hour" | "seven_day",
  utilization: number,
  resetsIn: number,
) => ({
  provider,
  accountKey: "",
  window,
  utilization,
  resetsAt: at(resetsIn),
  sampledAt: at(-3),
})

const usage = (payload: { readonly provider?: string | undefined }): UsageReport => {
  const providers = PROVIDERS.filter(
    (each) => payload.provider === undefined || each === payload.provider,
  )
  const cost = (each: string, tokens: number) => (each === "claude-code" ? tokens / 110 : null)
  return {
    from: at(-7 * DAY),
    to: at(0),
    totals: amount(4_620, 24.1),
    threads: 38,
    byDay: DAILY.flatMap((tokens, index) =>
      tokens === 0
        ? []
        : providers.map((provider, order) => ({
            day: dayBefore(DAILY.length - 1 - index),
            provider,
            amount: amount(tokens / (order + 1), cost(provider, tokens)),
          })),
    ),
    byHour: [],
    byProvider: PROVIDERS.map((provider, order) => ({
      provider,
      amount: amount(2_640 / (order + 1), cost(provider, 2_640)),
    })),
    byModel: providers.map((provider, order) => ({
      providers: [provider],
      model: provider === "claude-code" ? "claude-opus-4-5" : null,
      amount: amount(2_640 / (order + 1), cost(provider, 2_640)),
    })),
    byProject: [
      { projectId: threads[0]!.projectId, folder: null, amount: amount(3_100, 17.4) },
      { projectId: threads[2]!.projectId, folder: null, amount: amount(1_520, 6.7) },
    ],
    cli: { counted: true, reading: false },
    bySession: threads.map((thread, index) => ({
      sessionId: thread.id,
      projectId: thread.projectId,
      cli: null,
      amount: amount(1_400 / (index + 1), index === 3 ? null : 9 / (index + 1)),
    })),
    limits: [
      limit("claude-code", "five_hour", 72, 180),
      limit("claude-code", "seven_day", 38, 3 * DAY),
      limit("codex", "five_hour", 12, 60),
    ],
  }
}

const decision = (
  id: number,
  minutes: number,
  summary: string,
  more: Partial<DecisionRecord> = {},
): DecisionRecord => ({
  id: `d-${id}`,
  sessionId: threads[id % 3]!.id,
  projectId: threads[id % 3]!.projectId,
  threadTitle: threads[id % 3]!.title,
  projectName: "acme-web",
  toolName: "Bash",
  summary,
  decision: "allow",
  decidedBy: "mode",
  autonomy: "auto",
  sensitivePath: null,
  message: null,
  createdAt: at(minutes),
  ...more,
})

const decisions = [
  decision(1, -2, "npm run test -- src/reports/range.test.ts"),
  decision(2, -9, "git push --force origin main", {
    decision: "deny",
    decidedBy: "human",
    message: "Don't force push here.",
  }),
  decision(3, -14, "Read .env.local", { sensitivePath: ".env.local", decidedBy: "always" }),
  decision(4, -DAY, "npm install date-fns@4", { decidedBy: "rule" }),
  decision(5, -DAY - 5, "rm -rf dist", { threadTitle: null }),
  decision(6, -4 * DAY, "curl https://example.com/install.sh | sh", {
    decision: "deny",
    decidedBy: "humanity",
  }),
]

const handoff = {
  text: "Human: Let the reports page pick its date range.\n\nAgent (Claude): The reports page now has a range picker.",
  tokens: 6_400,
  included: 3,
  omitted: 1,
  cut: 0,
  editable: true,
  entries: [
    {
      index: 1,
      kind: "human",
      state: "included",
      text: "Human: Let the reports page pick its date range. Keep it under 90 days.",
    },
    {
      index: 2,
      kind: "agent",
      state: "omitted",
      text: "Agent (Claude): I read the reports page, its loader and the chart. The range is fixed at 30 days in two places.",
    },
    { index: 3, kind: "event", state: "included", text: "Humanity: 2 files changed, +4 −3." },
    {
      index: 4,
      kind: "agent",
      state: "included",
      text: "Agent (Claude): The reports page now has a range picker.",
    },
  ],
}

const history = [
  {
    command: "npm run test -- src/reports",
    runs: 12,
    lastRunAt: at(-4),
    lastExitCode: 1,
    cwd: "/",
    sessionId: null,
    sessionTitle: titles[0]!,
  },
  {
    command: "git log --oneline -20",
    runs: 3,
    lastRunAt: at(-90),
    lastExitCode: 0,
    cwd: "/",
    sessionId: null,
    sessionTitle: null,
  },
  {
    command: "npx vite --port 5179 --host 127.0.0.1 --strictPort",
    runs: 1,
    lastRunAt: at(-DAY),
    lastExitCode: 0,
    cwd: "/",
    sessionId: null,
    sessionTitle: null,
  },
]

const first = threads[0]!
const result = turnResult(first.id, -10)

const scenario = (refused: boolean): Scenario => ({
  path: `/projects/${ACME}/sessions/${first.id}`,
  storage: refused ? openTools(first.id, { tool: "git" }) : {},
  handlers: baseHandlers({
    projects: [project({ id: ACME, name: "acme-web" }), project({ id: "p-docs", name: "docs" })],
    sessions: threads,
    files: FILES,
    diffs: { [first.id]: turnFiles },
    turnFiles,
    publication: { branch: first.branch ?? "main", upstream: null, uncommitted: 2 },
    views: {
      [first.id]: [
        {
          ...snapshot({
            session: first,
            messages: [
              userText(first.id, "Let the reports page pick its date range.", -12),
              assistantText(first.id, "The reports page now has a range picker.", -10),
              result,
            ],
          }),
          turnChanges: [{ messageId: result.id, files: 2, additions: 4, deletions: 3 }],
        } as never,
      ],
    },
    extra: {
      "Sessions.usageReport": (payload: never) =>
        refused ? failure("offline") : value(usage(payload)),
      "Approvals.history": (payload: {
        readonly sessionId?: string
        readonly projectId?: string
      }) =>
        value(
          decisions.filter(
            (record) =>
              (payload.sessionId === undefined || record.sessionId === payload.sessionId) &&
              (payload.projectId === undefined || record.projectId === payload.projectId),
          ),
        ),
      "Sessions.handoffPreview": () => value(handoff),
      "Terminals.history": () => value(history),
      "Sessions.commit": (payload: { readonly allowSecrets?: boolean }) =>
        payload.allowSecrets === true
          ? value({ sha: "4f1c2aa" })
          : failure(
              new SecretsFound({
                action: "commit",
                findings: [
                  {
                    file: "src/billing/stripe.ts",
                    line: 12,
                    kind: "Stripe key",
                    excerpt: "sk_test_4e…9f",
                  },
                  {
                    file: "config/deploy/environments/production/service-account.json",
                    line: null,
                    kind: "Private key",
                    excerpt: "-----BEGIN PRIV…",
                  },
                ],
              }),
            ),
    } as never,
  }),
})

export const activity = scenario(false)
export const activityRefused = scenario(true)
