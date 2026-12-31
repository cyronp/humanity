import {
  DEFAULT_EDITOR_PREFERENCES,
  DEFAULT_TERMINAL_PREFERENCES,
  DEFAULT_TOOLS_PREFERENCES,
  DEFAULT_WORKFLOW_PREFERENCES,
  NO_PINS,
  type ArchitectureDecision,
  type Bookmark,
  type DecisionRecord,
  type LimitHandoff,
  MANUAL_SOURCE,
  ProjectId,
  SessionId,
  type UsageAmount,
  type UsageForecast,
  type UsageReport,
} from "@humanity/contracts"
import { installFakeDesktop } from "../fakeDesktop.ts"
import {
  assistantText,
  at,
  openTools,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  userText,
} from "../fixtures.ts"
import { type MockHandlers, value } from "../mockSocket.ts"
import { reportsPage } from "../reportsPage.ts"
import { type BaseOptions, baseHandlers } from "./base.ts"
import { checksBarAndTurn } from "./checksAndSecrets.ts"
import { MEMORIES, memory, more } from "./evidence.ts"
import { common } from "./missionControl.ts"
import { everyProvider } from "./models.ts"
import { ACME, BILLING } from "./world.ts"

const PATH = "/projects/p-acme/sessions/"
const RANGE = SessionId.make("s-range")

const scenario = (
  options: Partial<BaseOptions> & { readonly path?: string },
  rest: Partial<Scenario> = {},
): Scenario => {
  const { path = `${PATH}s-range`, extra, ...own } = options
  return {
    path,
    handlers: baseHandlers({ ...common, ...own, extra: { ...common.extra, ...more, ...extra } }),
    ...rest,
  }
}

const FAILURE = [
  "FAIL src/reports/range.test.ts > cuts a long range",
  "AssertionError: expected 120 to be 90",
  " at src/reports/range.test.ts:14:24",
].join("\n")

const stuckThread = session({
  id: "s-stuck",
  projectId: ACME,
  title: "Cut report ranges at 90 days",
  branch: "humanity/3d10-cut-ranges",
  inWorktree: true,
  status: "running",
  updatedAt: at(0),
})

const stuckTurn = toolTurn(
  "s-stuck",
  ["a", "b", "c"].flatMap((id) => [
    {
      id: `edit-${id}`,
      name: "Edit",
      input: { file_path: "src/reports/range.ts", old_string: "days", new_string: `days_${id}` },
      output: "The file was updated.",
    },
    {
      id: `test-${id}`,
      name: "Bash",
      input: { command: "npm test -- range" },
      output: FAILURE,
      status: "failed" as const,
    },
  ]),
  -6,
)

const stuck = scenario({
  path: `${PATH}s-stuck`,
  sessions: [stuckThread, ...common.sessions],
  views: {
    "s-stuck": [
      snapshot({
        session: stuckThread,
        messages: [
          userText("s-stuck", "Reports must never cover more than 90 days.", -7),
          ...stuckTurn.messages,
        ],
        toolCalls: stuckTurn.toolCalls,
        contextUsed: 61_000,
      }),
    ],
  },
})

const limitThread = session({
  id: "s-limit",
  projectId: ACME,
  title: "Move invoices to the new table",
  branch: "humanity/81aa-invoice-table",
  inWorktree: true,
  status: "error",
  updatedAt: at(-1),
})

const destination = {
  provider: "codex",
  accountId: "default",
  accountName: "Default login",
  model: "gpt-sol",
  quotaUsed: 22,
} as const

const HANDOFF: LimitHandoff = {
  destination,
  destinations: [
    destination,
    { ...destination, provider: "antigravity", model: "gemini-neon", quotaUsed: null },
  ],
  message: [
    "The agent before you ran out of its plan's quota. Continue its work from here.",
    "",
    "Not finished yet:",
    "- Move the totals row",
    "- Delete the old table",
    "",
    "Changed files to look at first:",
    "- src/invoices/InvoiceTable.tsx",
    "",
    "Checks to run again:",
    "- test",
  ].join("\n"),
  tasks: ["Move the totals row", "Delete the old table"],
  files: ["src/invoices/InvoiceTable.tsx"],
  checks: ["test"],
  retries: ["queued-1"],
  preview: {
    text: "",
    tokens: 5_200,
    included: 3,
    omitted: 0,
    cut: 0,
    editable: true,
    entries: [
      {
        index: 0,
        kind: "human",
        text: "Move the invoices page to the new table component.",
        state: "included",
      },
      {
        index: 1,
        kind: "agent",
        text: "The rows and the sorting are moved. The totals row is next.",
        state: "included",
      },
      { index: 2, kind: "event", text: "test failed: 2 tests in InvoiceTable", state: "included" },
    ],
  },
}

const limitReached = scenario({
  path: `${PATH}s-limit`,
  sessions: [limitThread, ...common.sessions],
  views: {
    "s-limit": [
      snapshot({
        session: limitThread,
        messages: [
          userText("s-limit", "Move the invoices page to the new table component.", -30),
          assistantText(
            "s-limit",
            "The rows and the sorting are moved. The totals row is next.",
            -4,
          ),
        ],
        contextUsed: 88_000,
      }),
      {
        _tag: "UsageUpdated",
        usage: {
          context: { usedTokens: 88_000, maxTokens: 200_000 },
          plan: {
            fiveHour: { utilization: 100, resetsAt: at(95) },
            sevenDay: { utilization: 64, resetsAt: at(4000) },
            models: [],
          },
        },
      },
      { _tag: "SessionStatusChanged", status: "error", error: "You've hit your usage limit." },
    ],
  },
  extra: { ...everyProvider, "LimitHandoff.prepare": () => value(HANDOFF) },
})

const spent = (tokens: number, costUsd: number): UsageAmount => ({
  turns: Math.round(tokens / 40_000),
  inputTokens: tokens * 0.1,
  outputTokens: tokens * 0.05,
  cacheReadTokens: tokens * 0.8,
  cacheCreationTokens: tokens * 0.05,
  costUsd,
})

const dayOf = (daysAgo: number) => at(-daysAgo * 24 * 60).slice(0, 10)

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
  sampledAt: at(-2),
})

const LIMITS = [
  limit("claude-code", "five_hour", 72, 140),
  limit("claude-code", "seven_day", 41, 5200),
  limit("codex", "five_hour", 18, 200),
]

const REPORT: UsageReport = {
  from: at(-7 * 24 * 60),
  to: at(0),
  totals: spent(9_400_000, 21.4),
  threads: 23,
  byDay: Array.from({ length: 7 }, (_, index) => ({
    day: dayOf(6 - index),
    provider: "claude-code" as const,
    amount: spent([700, 1500, 1100, 2100, 900, 1400, 1700][index]! * 1000, 3),
  })),
  byHour: [],
  byProvider: [
    { provider: "claude-code", amount: spent(8_100_000, 18.2) },
    { provider: "codex", amount: spent(1_300_000, 3.2) },
  ],
  byModel: [
    { model: "opus", providers: ["claude-code"], amount: spent(6_000_000, 15.1) },
    { model: "sonnet", providers: ["claude-code"], amount: spent(2_100_000, 3.1) },
  ],
  byProject: [
    { projectId: ProjectId.make(ACME), folder: null, amount: spent(7_000_000, 16) },
    { projectId: ProjectId.make(BILLING), folder: null, amount: spent(2_400_000, 5.4) },
  ],
  bySession: [],
  cli: { counted: false, reading: false },
  limits: LIMITS,
}

const forecast = (
  sample: (typeof LIMITS)[number],
  state: UsageForecast["state"],
  more: Partial<UsageForecast> = {},
): UsageForecast => ({
  provider: sample.provider,
  accountKey: sample.accountKey,
  window: sample.window,
  state,
  utilization: sample.utilization,
  resetsAt: sample.resetsAt,
  expectedAt: null,
  earliestAt: null,
  latestAt: null,
  observedFrom: at(-160),
  updatedAt: at(-2),
  samples: 24,
  note: null,
  ...more,
})

const FORECASTS = [
  forecast(LIMITS[0]!, "before_reset", {
    expectedAt: at(62),
    earliestAt: at(41),
    latestAt: at(98),
  }),
  forecast(LIMITS[1]!, "after_reset", { expectedAt: at(9000), observedFrom: at(-6000) }),
  forecast(LIMITS[2]!, "unknown", {
    samples: 2,
    note: "There are too few readings since the window started.",
  }),
]

const bookmark = (id: string, title: string, note: string, extra: Partial<Bookmark> = {}) =>
  ({
    id,
    projectId: ProjectId.make(ACME),
    sessionId: RANGE,
    kind: "message",
    targetId: id,
    messageId: id,
    title,
    note,
    threadTitle: "Let the reports page pick its date range",
    available: true,
    createdAt: at(-200),
    ...extra,
  }) satisfies Bookmark

const BOOKMARKS = [
  bookmark("b1", "Why ranges stop at 90 days", "Show this to Maya before the release."),
  bookmark("b2", "Keep sessions in SQLite", "", {
    kind: "decision",
    threadTitle: "Refactor auth middleware to use sessions",
  }),
  bookmark("b3", "The turn where the test broke", "Compare it with the turn before.", {
    kind: "replay",
  }),
  bookmark("b4", "Old importer notes", "", {
    available: false,
    threadTitle: "Drop the legacy CSV importer",
  }),
]

const decision = (
  id: string,
  title: string,
  rationale: string,
  days: number,
  extra: Partial<ArchitectureDecision> = {},
): ArchitectureDecision => ({
  id,
  projectId: ProjectId.make(ACME),
  title,
  rationale,
  decidedAt: at(-days * 24 * 60),
  supersededBy: null,
  memoryId: null,
  source: MANUAL_SOURCE,
  updatedAt: at(-days * 24 * 60),
  ...extra,
})

const DECISIONS = [
  decision(
    "d2",
    "Keep reports in SQLite",
    "One file to back up, and nobody has to run a server.",
    6,
    {
      memoryId: "m1",
      source: {
        kind: "message",
        sessionId: RANGE,
        messageId: "msg-1",
        label: "Let the reports page pick its date range",
      },
    },
  ),
  decision("d1", "Keep reports in Postgres", "The team knew it already.", 41, {
    supersededBy: "d2",
  }),
  decision("d3", "Sign people in with sessions, not tokens", "A session can be ended at once.", 12),
]

const record = (
  id: string,
  summary: string,
  minute: number,
  extra: Partial<DecisionRecord> = {},
): DecisionRecord => ({
  id,
  sessionId: RANGE,
  projectId: ProjectId.make(ACME),
  threadTitle: "Let the reports page pick its date range",
  projectName: "acme-dashboard",
  toolName: "Bash",
  summary,
  decision: "allow",
  decidedBy: "human",
  autonomy: "ask",
  sensitivePath: null,
  message: null,
  createdAt: at(minute),
  ...extra,
})

const decisions = (view: "permissions" | "architecture") =>
  scenario(
    {
      extra: {
        "Memory.decisions": () => value(DECISIONS),
        "Approvals.history": () =>
          value([
            record("r1", "npm run test -- src/reports", -5),
            record("r2", ".env.local", -9, {
              decision: "deny",
              toolName: "Edit",
              sensitivePath: ".env.local",
            }),
            record("r3", "npm install", -20, { decidedBy: "mode", autonomy: "auto" }),
          ]),
      },
    },
    {
      after: () =>
        void import("@/features/decisions/decisions").then((all) =>
          all.openDecisions({ projectId: ProjectId.make(ACME), view }),
        ),
    },
  )

const RIVALS = [
  ...MEMORIES,
  memory("m5", "Use yarn for every script.", {
    state: "suggested",
    source: {
      kind: "correction",
      sessionId: RANGE,
      messageId: "msg-1",
      label: "Let the reports page pick its date range",
    },
  }),
]

const memorySettings = (extra: MockHandlers = {}) =>
  scenario(
    { extra },
    {
      after: () =>
        void import("@/features/settings/settings").then((all) => all.openSettings("memory", ACME)),
    },
  )

const SAID = "Cut the range at 90 days. Then run the tests again and tell me".split(" ")
const FINISHED_WORDS = 6

const installFakeSpeech = () => {
  const words = SAID.map((text, index) => ({ text, start: index / 2, end: (index + 1) / 2 }))
  class FakeRecognizer extends EventTarget {
    postMessage({ type, run }: { readonly type: string; readonly run: number }) {
      const say = (message: object) =>
        this.dispatchEvent(new MessageEvent("message", { data: { run, ...message } }))
      const finished = { type: "commit", words: words.slice(0, FINISHED_WORDS) }
      const open = words.slice(FINISHED_WORDS)
      if (type === "start") {
        setTimeout(
          () => say({ type: "heard", events: [finished, { type: "partial", open, tail: [] }] }),
          200,
        )
      }
      if (type === "finish") {
        setTimeout(() => say({ type: "finished", events: [{ type: "commit", words: open }] }), 50)
      }
    }
    terminate() {}
  }
  Object.assign(window, { Worker: FakeRecognizer })
  const listen = () => {
    const context = new AudioContext()
    const voice = context.createMediaStreamDestination()
    for (const [frequency, volume] of [
      [140, 0.5],
      [420, 0.25],
      [900, 0.12],
      [2100, 0.05],
    ] as const) {
      const tone = new OscillatorNode(context, { frequency, type: "sawtooth" })
      tone.connect(new GainNode(context, { gain: volume })).connect(voice)
      tone.start()
    }
    return Promise.resolve(voice.stream)
  }
  Object.assign(navigator.mediaDevices, { getUserMedia: listen })
}

const REPORTS = "http://localhost:5173/reports"

const inBrowser = scenario(
  {
    extra: { "Preview.probe": () => value({ _tag: "Ok", status: 200 }) },
    servers: [
      {
        port: 5173,
        url: "http://localhost:5173/",
        pid: 31842,
        processName: "node",
        terminalId: null,
      },
    ],
  },
  {
    storage: {
      ...openTools("s-range", { tool: "browser" }),
      "humanity.browser.s-range": JSON.stringify({
        tabs: [{ id: "tab-reports", url: REPORTS, title: "Reports · Acme", zoom: 1 }],
        active: "tab-reports",
        seen: [REPORTS],
      }),
    },
    before: () =>
      installFakeDesktop({
        "http://localhost:5173": { title: "Reports · Acme", html: reportsPage(), live: true },
      }),
  },
)

/** Keeps what is switched, as the daemon does. */
export const switches = (): MockHandlers => {
  let saved: unknown = DEFAULT_WORKFLOW_PREFERENCES
  return {
    "Preferences.getWorkflow": () => value(saved),
    "Preferences.setWorkflow": (payload: { readonly workflow: unknown }) => {
      saved = payload.workflow
      return value(saved)
    },
  }
}

/** Settings pages whose changes stay, so what follows them can be seen. */
const keepsSettings = (): MockHandlers => {
  let terminal: unknown = DEFAULT_TERMINAL_PREFERENCES
  let editor: unknown = DEFAULT_EDITOR_PREFERENCES
  let tools: unknown = DEFAULT_TOOLS_PREFERENCES
  let pinned: unknown = NO_PINS
  return {
    "Preferences.getTerminal": () => value(terminal),
    "Preferences.setTerminal": (payload: { readonly terminal: unknown }) =>
      value((terminal = payload.terminal)),
    "Preferences.getEditor": () => value(editor),
    "Preferences.setEditor": (payload: { readonly editor: unknown }) =>
      value((editor = payload.editor)),
    "Preferences.getTools": () => value(tools),
    "Preferences.setTools": (payload: { readonly tools: unknown }) =>
      value((tools = payload.tools)),
    "Preferences.getPinnedDefaults": () => value(pinned),
    "Preferences.setPinnedDefaults": (payload: { readonly pinned: unknown }) =>
      value((pinned = payload.pinned)),
  }
}

const settingsPage = (section: "tools" | "chat" | "terminal" | "editor" | "general") =>
  scenario(
    { extra: keepsSettings() },
    {
      after: () =>
        void import("@/features/settings/settings").then((all) => all.openSettings(section)),
    },
  )

export const insightScenarios: Readonly<Record<string, Scenario>> = {
  "settings-workflow": scenario(
    { extra: switches() },
    {
      after: () =>
        void import("@/features/settings/settings").then((all) => all.openSettings("workflow")),
    },
  ),
  "settings-agent-tools": settingsPage("tools"),
  "settings-permissions": settingsPage("chat"),
  "settings-schedules": scenario(
    {
      extra: {
        ...keepsSettings(),
        "App.schedules": () =>
          value([
            {
              id: "t1",
              projectId: ACME,
              title: "Morning triage",
              prompt: "Read the issues opened since yesterday and label each one.",
              provider: "claude-code",
              model: null,
              effort: null,
              autonomy: "ask",
              worktree: false,
              repeat: "weekday",
              nextRunAt: "2027-01-04T09:00:00",
              lastRunAt: null,
              lastSessionId: null,
              problem: null,
              createdAt: "2026-12-28T09:00:00Z",
            },
            {
              id: "t2",
              projectId: ACME,
              title: "Update the dependencies",
              prompt: "Update the dependencies and open a pull request.",
              provider: "codex",
              model: null,
              effort: null,
              autonomy: "ask",
              worktree: true,
              repeat: null,
              nextRunAt: "2027-01-09T14:30:00",
              lastRunAt: null,
              lastSessionId: null,
              problem: null,
              createdAt: "2026-12-28T09:00:00Z",
            },
          ]),
      },
    },
    {
      after: () =>
        void import("@/features/settings/settings").then((all) => all.openSettings("chat")),
    },
  ),
  "settings-terminal-text": settingsPage("terminal"),
  "settings-editor-text": settingsPage("editor"),
  "settings-thread-rows": settingsPage("general"),
  "workflow-defaults": scenario({ extra: switches() }),
  "onboarding-workflow": scenario({ path: "/?onboarding=workflow", extra: switches() }),
  "stuck-thread": stuck,
  "limit-handoff": limitReached,
  "usage-forecast": scenario(
    {
      extra: {
        "Sessions.usageReport": () => value(REPORT),
        "Sessions.accountLimits": () =>
          value([
            {
              provider: "antigravity",
              accountId: "default",
              name: "Default",
              unavailable: null,
              plan: {
                fiveHour: null,
                sevenDay: null,
                models: [
                  { name: "Gemini 5-hour limit", utilization: 58, resetsAt: at(174) },
                  { name: "Claude and GPT 5-hour limit", utilization: 24, resetsAt: at(189) },
                ],
              },
            },
          ]),
        "Activity.forecasts": () => value(FORECASTS),
      },
    },
    {
      after: () =>
        void import("@/features/settings/settings").then((all) => all.openSettings("usage")),
    },
  ),
  bookmarks: scenario(
    { extra: { "Library.bookmarks": () => value(BOOKMARKS) } },
    {
      after: () =>
        void import("@/features/layout/appPanelState").then((all) =>
          all.appPanel.show({ kind: "bookmarks" }),
        ),
    },
  ),
  "decisions-architecture": decisions("architecture"),
  "decisions-permissions": decisions("permissions"),
  "memory-conflicts": memorySettings({
    "Memory.list": () =>
      value({
        memories: RIVALS,
        conflicts: [{ kind: "contradiction", memoryId: "m5", otherId: "m2" }],
      }),
  }),
  "memory-markdown": scenario(
    {
      extra: {
        "Memory.exportPreview": () =>
          value({
            path: "MEMORY.md",
            exists: true,
            before: "# Project memory\n\n## Conventions\n\n- Use npm for every script.\n",
            after:
              "# Project memory\n\n## Decisions\n\n- Reports never cover more than 90 days.\n\n## Conventions\n\n- Use npm for every script.\n",
          }),
      },
    },
    {
      after: () =>
        void import("@/features/memory/atoms").then((all) =>
          all.memoryFilesDialog.show({ projectId: ProjectId.make(ACME) }),
        ),
    },
  ),
  dictation: scenario(
    { extra: { "Speech.installed": () => value(["en-ru-uk"]) } },
    {
      before: installFakeSpeech,
      storage: { "humanity.preferences": JSON.stringify({ dictationLanguages: ["en"] }) },
    },
  ),
  "quiet-hours": scenario(
    {},
    {
      after: () =>
        void import("@/features/settings/settings").then((all) =>
          all.openSetting("general", "Quiet hours"),
        ),
    },
  ),
  "visual-browser": inBrowser,
  /** The Browser with visual checks off, to be offered after a screenshot. */
  "tool-offers-browser": { ...inBrowser, handlers: { ...inBrowser.handlers, ...switches() } },
  "proof-visual": {
    ...checksBarAndTurn,
    handlers: { ...checksBarAndTurn.handlers, "Captures.evidence": more["Captures.evidence"]! },
  },
}
