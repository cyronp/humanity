import type {
  AgentCommand,
  ChecksResult,
  PlanUsage,
  QueuedMessage,
  Session,
  SessionEvent,
} from "@humanity/contracts"
import type { DraftBlock } from "@/features/chat/blocks"
import { setChecksState } from "@/features/session/checks"
import { writeComposerDraft } from "@/features/session/drafts"
import {
  assistantText,
  at,
  confirmationApproval,
  type Scenario,
  session,
  snapshot,
  userText,
} from "../fixtures.ts"
import { failure, type MockHandlers, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { everyProvider } from "./models.ts"
import { ACME, backgroundThreads, projects } from "./world.ts"

const ID = "s-composer"

const thread = (overrides: Partial<Session> = {}): Session => ({
  ...session({
    id: ID,
    projectId: ACME,
    title: "Keep the header row in empty exports",
    branch: "humanity/7c1e-export-header",
    inWorktree: true,
    worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-composer",
    effort: "high",
    updatedAt: at(-1),
  }),
  ...overrides,
})

const PLAN: PlanUsage = {
  fiveHour: { utilization: 71, resetsAt: at(130) },
  sevenDay: { utilization: 38, resetsAt: at(60 * 40) },
  models: [],
}

const queued = (
  id: string,
  text: string,
  attachments: ReadonlyArray<string> = [],
  sendAt?: string,
): QueuedMessage => ({
  id,
  text,
  attachments,
  createdAt: at(-1),
  ...(sendAt === undefined ? {} : { sendAt }),
})

const QUEUE = [
  queued("q1", "Also cover the empty export in the tests"),
  queued("q2", "Use the date format from this screenshot", ["dates.png"]),
  queued("q3", "Then update the changelog"),
]

interface Options {
  readonly thread?: Partial<Session>
  readonly queued?: ReadonlyArray<QueuedMessage>
  readonly contextUsed?: number
  readonly plan?: PlanUsage | null
  readonly error?: string
  readonly handlers?: MockHandlers
  readonly draft?: { readonly text?: string; readonly blocks?: ReadonlyArray<DraftBlock> }
  readonly checks?: ReadonlyArray<ChecksResult>
  readonly asks?: string
  readonly suggestion?: string
  readonly commands?: ReadonlyArray<AgentCommand>
}

const scenario = (options: Options): Scenario => {
  const current = thread(options.thread)
  const base = snapshot({
    session: current,
    messages: [
      userText(ID, "Rename the report tabs to match the sidebar", -60),
      assistantText(ID, "The tabs now read Overview, Exports and Schedules.", -55),
      userText(ID, "The CSV export drops the header when a report has no rows. Keep it.", -8),
      assistantText(
        ID,
        "`exportCsv` now writes the header before it looks at the rows, so an empty report exports one line.",
        -5,
      ),
    ],
    contextUsed: options.contextUsed ?? 84_000,
    ...(options.suggestion === undefined ? {} : { suggestion: options.suggestion }),
    ...(options.commands === undefined ? {} : { commands: options.commands }),
    approvals:
      options.asks === undefined
        ? []
        : [
            confirmationApproval({
              id: "c-composer",
              sessionId: ID,
              toolUseId: "tu-composer",
              toolName: "Bash",
              input: { command: options.asks },
            }),
          ],
  })
  if (base._tag !== "Snapshot") throw new Error("expected a snapshot")
  const events: ReadonlyArray<SessionEvent> = [
    {
      ...base,
      queued: options.queued ?? [],
      usage: { ...base.usage, plan: options.plan === undefined ? PLAN : options.plan },
    },
    ...(options.error === undefined
      ? []
      : [
          {
            _tag: "SessionStatusChanged" as const,
            status: "error" as const,
            error: options.error,
          } as SessionEvent,
        ]),
  ]
  return {
    path: `/projects/${ACME}/sessions/${ID}`,
    storage: { "humanity.key-hint-sends": "9" },
    handlers: baseHandlers({
      projects,
      sessions: [current, ...backgroundThreads],
      views: { [ID]: events },
      extra: {
        "Sessions.budget": () => value(null),
        "Sessions.refreshUsage": () => value(undefined),
        "Sessions.otherAccountsUsage": () => value([]),
        ...options.handlers,
      },
    }),
    before: () =>
      writeComposerDraft(ID, {
        text: options.draft?.text ?? "",
        chosen: [],
        attachments: [],
        blocks: options.draft?.blocks ?? [],
      }),
    after: () => {
      if (options.checks !== undefined) {
        setChecksState(ID, { _tag: "done", results: options.checks })
      }
    },
  }
}

const FAILED: ReadonlyArray<ChecksResult> = [
  {
    suite: "lint",
    command: "npm run lint",
    outcome: "passed",
    exitCode: 0,
    durationMs: 9_000,
    output: "",
    terminalId: null,
  } as unknown as ChecksResult,
  {
    suite: "test",
    command: "npm test",
    outcome: "failed",
    exitCode: 1,
    durationMs: 48_000,
    output: "FAIL src/reports/export.test.ts\n  × keeps the header row",
    terminalId: "t-checks",
  } as unknown as ChecksResult,
]

const BLOCKS: ReadonlyArray<DraftBlock> = [
  {
    id: "b1",
    kind: "checks",
    title: "Checks output",
    detail: "test",
    text: "1 check failed.\n\n`test` failed (exit code 1): `npm test`",
  },
  {
    id: "b2",
    kind: "comments",
    title: "2 review comments",
    detail: "export.ts",
    text: "src/reports/export.ts, line 42:\n> return header\nKeep the newline.",
  },
  {
    id: "b3",
    kind: "issue",
    title: "Issue #142",
    detail: "Empty exports lose their header, 3 comments",
    text: "Issue #142: Empty exports lose their header",
  },
]

const MANY_BLOCKS: ReadonlyArray<DraftBlock> = [
  ...BLOCKS,
  {
    id: "b4",
    kind: "terminal",
    title: "Terminal #2",
    detail: "npm run dev",
    text: "Error: EADDRINUSE",
  },
  {
    id: "b5",
    kind: "page",
    title: "Page errors",
    detail: "3 errors",
    text: "GET /api/reports 500",
  },
  {
    id: "b6",
    kind: "element",
    title: "button.export",
    detail: "/reports",
    text: "<button>Export</button>",
  },
  { id: "b7", kind: "paste", title: "Pasted text", detail: "84 lines", text: "id,total\n1,20" },
]

export const composerScenarios: Readonly<Record<string, Scenario>> = {
  "composer-quiet": scenario({}),
  "composer-agent-commands": scenario({
    draft: { text: "/co" },
    commands: [
      {
        name: "compact",
        description: "Free up context by summarizing the conversation so far",
        hint: "<optional custom summarization instructions>",
      },
      { name: "context", description: "Show current context usage", hint: "" },
      { name: "changelog", description: "Write this week's changelog", hint: "[since]" },
      {
        name: "security-review",
        description: "Complete a security review of the pending changes on the current branch",
        hint: "",
      },
    ],
  }),
  "composer-suggestion": scenario({ suggestion: "now do the same for the PDF export" }),
  "composer-suggestion-off": scenario({
    suggestion: "now do the same for the PDF export",
    handlers: { "Preferences.getComposer": () => value({ suggestPrompts: false }) },
  }),
  "composer-models": scenario({ handlers: everyProvider }),
  "composer-models-working": scenario({
    thread: { status: "running" },
    handlers: everyProvider,
  }),
  "composer-low-context": scenario({ contextUsed: 164_000 }),
  "composer-working": scenario({ thread: { status: "running" } }),
  "composer-typing-while-working": scenario({
    thread: { status: "running" },
    queued: QUEUE,
    draft: { text: "Also cover the PDF export" },
  }),
  "composer-one-queued": scenario({ thread: { status: "running" }, queued: QUEUE.slice(0, 1) }),
  "composer-waiting": scenario({ thread: { status: "interrupted" }, queued: QUEUE }),
  "composer-cannot-steer": scenario({
    thread: { status: "running", provider: "antigravity", model: null, effort: null },
    queued: QUEUE.slice(0, 1),
  }),
  "composer-blocks": scenario({ draft: { text: "Fix these together", blocks: BLOCKS } }),
  "composer-many-blocks": scenario({ draft: { text: "Fix these together", blocks: MANY_BLOCKS } }),
  "composer-limit": scenario({
    plan: { ...PLAN, fiveHour: { utilization: 100, resetsAt: at(130) } },
    error: "Claude usage limit reached.",
    draft: { text: "Now do the same for the PDF export" },
  }),
  "composer-timed": scenario({
    thread: { status: "error" },
    queued: [queued("q4", "Now do the same for the PDF export", [], at(131))],
  }),
  "composer-trouble": scenario({
    contextUsed: 188_000,
    checks: FAILED,
    handlers: {
      "Sessions.budget": () => value({ scope: "day", unit: "usd", spent: 10.02, cap: 10 }),
      "Sessions.sendMessage": () =>
        failure({ _tag: "AttachmentRejected", name: "demo.mov", reason: "The daemon refused it." }),
    },
    queued: QUEUE.slice(0, 1),
    draft: { text: "Keep the header row when a report has no rows" },
  }),
  "composer-asks": scenario({
    thread: { status: "waiting_for_human", autonomy: "ask" },
    queued: QUEUE.slice(0, 1),
    asks: "npm run test -- src/reports",
  }),
  "composer-cli": scenario({ thread: { cliSince: at(-3) } }),
  "composer-ended": scenario({
    thread: { status: "ended" },
    draft: { text: "Now do the same for the PDF export", blocks: BLOCKS },
  }),
}
