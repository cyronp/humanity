import {
  type Attempt,
  type BriefingEntry,
  type Capture,
  MANUAL_SOURCE,
  type Memory,
  type MergeSimulation,
  type MergeSimulationCandidate,
  ProjectId,
  type PromptTemplate,
  type PromptTemplateDraft,
  type ReplayEntry,
  type ReplayRevision,
  SessionId,
} from "@humanity/contracts"
import { installFakeDesktop } from "../fakeDesktop.ts"
import { at, fileDiff, type Scenario } from "../fixtures.ts"
import { type MockHandlers, stream, value } from "../mockSocket.ts"
import { reportsPage } from "../reportsPage.ts"
import { baseHandlers } from "./base.ts"
import { compareRuns, RUNS } from "./compare.ts"
import { terminal } from "./crossPanel.ts"
import { common } from "./missionControl.ts"
import { ACME, BILLING } from "./world.ts"

const THREAD = SessionId.make("s-range")
const PATH = "/projects/p-acme/sessions/s-range"

export const memory = (id: string, statement: string, more: Partial<Memory> = {}): Memory => ({
  id,
  projectId: ProjectId.make(ACME),
  category: "convention",
  statement,
  rationale: "",
  state: "approved",
  pinned: false,
  supersededBy: null,
  providers: null,
  source: MANUAL_SOURCE,
  createdAt: at(-600),
  updatedAt: at(-600),
  ...more,
})

export const MEMORIES = [
  memory("m1", "Reports never cover more than 90 days.", { category: "decision", pinned: true }),
  memory("m2", "Use npm for every script."),
  memory("m3", "Explain a plan before a large change.", {
    projectId: null,
    category: "preference",
  }),
  memory("m4", "The date picker test fails when the clock is mocked twice.", {
    category: "mistake",
    state: "suggested",
  }),
]

const news = (
  id: string,
  kind: BriefingEntry["kind"],
  threadTitle: string,
  text: string,
  minute: number,
  projectId = ACME,
): BriefingEntry => ({
  id,
  kind,
  sessionId: SessionId.make(id),
  projectId: ProjectId.make(projectId),
  threadTitle,
  text,
  messageId: null,
  at: at(minute),
  unresolved: kind === "waiting",
})

const NEWS = [
  news(
    "s-auth",
    "waiting",
    "Refactor auth middleware to use sessions",
    "Asks to run a command",
    -1,
  ),
  news("s-invoices", "completed", "Add CSV export to invoices page", "Finished", -6, BILLING),
  news("s-flaky", "checks", "Fix flaky date picker test", "test failed", -18),
]

const entry = (
  id: string,
  kind: ReplayEntry["kind"],
  title: string,
  minute: number,
  more: Partial<ReplayEntry> = {},
): ReplayEntry => ({
  id,
  kind,
  at: at(minute),
  title,
  detail: null,
  tone: "neutral",
  messageId: null,
  terminalId: null,
  captureId: null,
  revisionId: null,
  ...more,
})

const ENTRIES = [
  entry("1", "prompt", "Let the reports page pick its date range", -30, { messageId: "m-1" }),
  entry("2", "checkpoint", "State of the files kept before this message", -30, {
    revisionId: "r1",
  }),
  entry("3", "edit", "src/reports/range.ts", -28, { detail: "+4 −1" }),
  entry("4", "checks", "test passed", -26, { tone: "good", terminalId: "t-1" }),
  entry("5", "prompt", "Cut long ranges in one place", -20, { messageId: "m-2" }),
  entry("6", "decision", "You allowed npm install", -19),
  entry("7", "checks", "test failed", -15, { tone: "bad", detail: "FAIL range.test.ts" }),
  entry("8", "checkpoint", "State of the files kept after this turn", -14, { revisionId: "r3" }),
]

const revision = (id: string, label: string, more: Partial<ReplayRevision>): ReplayRevision => ({
  id,
  kind: "after_turn",
  messageId: id,
  at: at(-20),
  label,
  forkMessageId: null,
  latest: false,
  available: true,
  unavailableReason: null,
  checks: [],
  ...more,
})

const check = (outcome: "passed" | "failed") => ({
  runId: `run-${outcome}`,
  suite: "test",
  definition: "npm test",
  outcome,
  trigger: "agent" as const,
  at: at(-15),
  terminalId: null,
  output: "",
})

const REVISIONS = [
  revision("r1", "Let the reports page pick its date range", {
    kind: "before_message",
    forkMessageId: "m-1",
    checks: [check("passed")],
  }),
  revision("r2", "Cut long ranges in one place", { kind: "before_message", forkMessageId: "m-2" }),
  revision("r3", "Cut long ranges in one place", { latest: true, checks: [check("failed")] }),
]

const replay: MockHandlers = {
  "Replay.timeline": (payload: { readonly kinds?: ReadonlyArray<string> }) =>
    value({
      entries: ENTRIES.filter((each) => payload.kinds?.includes(each.kind) ?? true),
      before: null,
      total: ENTRIES.length,
      restorable: 3,
    }),
  "Replay.revisions": () => value(REVISIONS),
  "Replay.compare": () =>
    value({
      from: REVISIONS[0],
      to: REVISIONS[2],
      files: [
        fileDiff(
          "src/reports/range.ts",
          "export const rangeOf = (days: number) => {\n  return last(days)\n}\n",
          "export const rangeOf = (days: number) => {\n  return last(Math.min(days, 90))\n}\n",
        ),
      ],
      gap: null,
    }),
  "Replay.breaks": () =>
    value([
      {
        suite: "test",
        interval: {
          _tag: "Interval",
          lastPass: "r1",
          firstFail: "r3",
          between: ["r2"],
          inconsistent: false,
        },
        approved: true,
        investigation: null,
      },
      { suite: "lint", interval: { _tag: "NoFailure" }, approved: true, investigation: null },
    ]),
}

export const attempt = (
  id: string,
  model: string,
  first: Attempt["first"],
  more: Partial<Attempt> = {},
): Attempt => ({
  sessionId: SessionId.make(id),
  projectId: ProjectId.make(ACME),
  title: `Thread ${id}`,
  groupId: null,
  kind: "single",
  provider: "claude-code",
  model,
  requested: model,
  effort: null,
  category: "backend",
  categoryEdited: false,
  submittedAt: at(-3000),
  first,
  firstAt: at(-2990),
  verifiedAt: first === "passed" ? at(-2990) : null,
  waitingMs: 60_000,
  tokens: 50_000,
  costUsd: 0.4,
  excluded: false,
  ...more,
})

const ATTEMPTS = [
  ...Array.from({ length: 9 }, (_, index) =>
    attempt(`o${index}`, "opus", index < 7 ? "passed" : "failed"),
  ),
  ...Array.from({ length: 4 }, (_, index) =>
    attempt(`n${index}`, "sonnet", index < 2 ? "passed" : "incomplete", { costUsd: null }),
  ),
]

const picture = (button: string, wide: number, bars: ReadonlyArray<number>): string => {
  const canvas = document.createElement("canvas")
  canvas.width = 390
  canvas.height = 600
  const context = canvas.getContext("2d")!
  const box = (color: string, x: number, y: number, width: number, height: number) => {
    context.fillStyle = color
    context.beginPath()
    context.roundRect(x, y, width, height, 8)
    context.fill()
  }
  const text = (words: string, x: number, y: number, size: number, color = "#0f172a") => {
    context.fillStyle = color
    context.font = `600 ${size}px system-ui, sans-serif`
    context.fillText(words, x, y)
  }
  context.fillStyle = "#f1f5f9"
  context.fillRect(0, 0, 390, 600)
  context.fillStyle = "#ffffff"
  context.fillRect(0, 0, 390, 56)
  text("Acme", 20, 35, 17)
  text("Reports", 20, 96, 22)
  box("#2563eb", 20, 116, wide, 40)
  text(button, 36, 141, 14, "#ffffff")
  box("#ffffff", 20, 176, 168, 88)
  text("Revenue", 36, 204, 13, "#64748b")
  text("$48,210", 36, 238, 22)
  box("#ffffff", 202, 176, 168, 88)
  text("Orders", 218, 204, 13, "#64748b")
  text("1,204", 218, 238, 22)
  box("#ffffff", 20, 280, 350, 290)
  text("Revenue by day", 36, 310, 13, "#64748b")
  bars.forEach((height, index) => box("#93c5fd", 36 + index * 46, 550 - height, 32, height))
  return canvas.toDataURL("image/png").split(",")[1] ?? ""
}

const capture = (id: string, role: Capture["role"]): Capture => ({
  id,
  sessionId: THREAD,
  pairId: "pair",
  role,
  label: "Reports",
  frame: {
    url: "http://localhost:5173/reports",
    width: 390,
    height: 600,
    scale: 1,
    scrollX: 0,
    scrollY: 0,
  },
  manual: false,
  masks: [],
  consoleErrors: 0,
  networkErrors: 0,
  createdAt: at(role === "before" ? -20 : -5),
})

const visual: MockHandlers = {
  "Captures.evidence": () =>
    value({
      captures: [capture("before", "before"), capture("after", "after")],
      flows: [
        {
          id: "flow",
          sessionId: THREAD,
          name: "Pick a range",
          steps: [
            { _tag: "Navigate", path: "/reports" },
            { _tag: "Click", selector: "#range", label: "Range", sideEffect: false },
            { _tag: "Text", selector: "#range", text: "30 days" },
          ],
          updatedAt: at(-5),
        },
      ],
      results: [
        {
          id: "result",
          flowId: "flow",
          flowName: "Pick a range",
          viewport: "phone",
          outcome: "failed",
          step: 2,
          detail: 'Expected "30 days" and found "7 days".',
          captureId: null,
          consoleErrors: 1,
          networkErrors: 0,
          freshness: "current",
          createdAt: at(-4),
        },
      ],
    }),
  "Captures.image": (payload: { readonly captureId: string }) =>
    value(
      payload.captureId === "before"
        ? picture("7 days", 84, [60, 90, 75, 130, 110, 160, 140])
        : picture("Last 30 days", 128, [60, 90, 75, 130, 170, 160, 200]),
    ),
}

const candidate = {
  id: "c1",
  provider: "claude-code",
  accountId: "default",
  accountName: "Default login",
  conversationId: "abc",
  folder: "C:/Users/dev/code/acme-dashboard",
  title: "Try a virtual list for the reports table",
  updatedAt: at(-300),
  resume: "native",
  resumeNote: null,
  imported: null,
} as const

const TEMPLATES: ReadonlyArray<PromptTemplate> = [
  {
    id: "t1",
    projectId: null,
    name: "Review a branch",
    text: "Review {{branch}} against {{base}} and list what could break. Do not push {{branch}}.",
    files: [],
    model: null,
    updatedAt: at(-900),
  },
  {
    id: "t2",
    projectId: ProjectId.make(ACME),
    name: "Fix a ticket",
    text: "Fix {{ticket}}. Write a failing test first, then the smallest change that makes it pass.",
    files: ["docs/testing.md"],
    model: { provider: "claude-code", model: "sonnet" },
    updatedAt: at(-700),
  },
]

/** Templates that can be saved and removed, to try the whole way through. */
const savedTemplates = (): MockHandlers => {
  let saved = TEMPLATES
  return {
    "Library.templates": () => value(saved),
    "Library.saveTemplate": (payload: { readonly template: PromptTemplateDraft }) => {
      const made: PromptTemplate = {
        ...payload.template,
        id: payload.template.id ?? `t${saved.length + 1}`,
        updatedAt: at(0),
      }
      saved = [...saved.filter((each) => each.id !== made.id), made]
      return value(made)
    },
    "Library.removeTemplate": (payload: { readonly id: string }) => {
      saved = saved.filter((each) => each.id !== payload.id)
      return value(undefined)
    },
  }
}

export const more: MockHandlers = {
  ...replay,
  ...visual,
  "Memory.list": () => value({ memories: MEMORIES, conflicts: [] }),
  "Memory.selection": () =>
    value({
      entries: MEMORIES.slice(0, 3).map((each) => ({
        memory: each,
        state: "included",
        tokens: 13,
      })),
      text: MEMORIES.slice(0, 3)
        .map((each) => `- ${each.statement}`)
        .join("\n"),
      tokens: 40,
      limitTokens: 1500,
    }),
  "Memory.decisions": () =>
    value([
      {
        id: "d1",
        projectId: ACME,
        title: "Keep reports in SQLite",
        rationale: "One file to back up, and nobody has to run a server.",
        decidedAt: at(-9000),
        supersededBy: null,
        memoryId: null,
        source: MANUAL_SOURCE,
        updatedAt: at(-9000),
      },
    ]),
  "Briefing.get": () => value({ acknowledgedAt: at(-120), entries: NEWS }),
  "Outcomes.history": () => value({ attempts: ATTEMPTS, selections: [] }),
  "Activity.map": () =>
    value({
      threads: [
        { sessionId: "s-range", worktree: "C:/w/s-range", inWorktree: true, activity: null },
        { sessionId: "s-auth", worktree: "C:/w/s-auth", inWorktree: true, activity: "Editing" },
      ],
      files: [
        {
          path: "src/server/app.ts",
          editing: ["s-auth"],
          edited: ["s-range"],
          shared: [],
          overlap: true,
        },
        {
          path: "src/reports/range.ts",
          editing: [],
          edited: ["s-range"],
          shared: [],
          overlap: false,
        },
      ],
      cut: false,
    }),
  "Imports.list": () =>
    value({
      candidates: [
        candidate,
        {
          ...candidate,
          id: "c2",
          provider: "codex",
          title: "Speed up the invoice export",
          resume: "handoff",
          resumeNote: "It ran in another folder.",
        },
      ],
      problems: [],
    }),
  "Imports.preview": () =>
    value({
      candidate,
      messages: 14,
      toolCalls: 32,
      skipped: 1,
      entries: [
        { kind: "human", text: "Try a virtual list" },
        { kind: "agent", text: "The table now renders only the rows on screen." },
      ],
      handoff: "Record of an earlier conversation…",
    }),
  "Library.templates": () => value(TEMPLATES),
}

const inThread = (after?: () => void): Scenario => ({
  path: PATH,
  handlers: baseHandlers({ ...common, extra: { ...common.extra, ...more } }),
  ...(after === undefined ? {} : { after }),
})

const settings = (section: "memory" | "outcomes" | "templates", scope?: string) =>
  inThread(
    () =>
      void import("@/features/settings/settings").then(({ openSettings }) =>
        openSettings(section, scope),
      ),
  )

const PORTS = [5173, 5174, 5175]

const arenaPreviews = (started: number): Scenario => ({
  ...compareRuns,
  handlers: {
    ...compareRuns.handlers,
    "Terminals.watch": ({ owner }: { readonly owner: { readonly sessionId?: string } }) =>
      stream([terminal({ id: `term-${owner.sessionId}`, title: "dev" })]),
    "Preview.servers": () =>
      stream(
        RUNS.slice(0, started).map((run, index) => ({
          port: PORTS[index],
          url: `http://localhost:${PORTS[index]}/`,
          pid: 4000 + index,
          processName: "node",
          terminalId: `term-${run.id}`,
        })),
      ),
    "Preview.probe": () => value({ _tag: "Ok", status: 200 }),
  },
  before: () =>
    installFakeDesktop(
      Object.fromEntries(
        PORTS.map((port, index) => [
          `http://localhost:${port}`,
          {
            title: `Run ${index + 1}`,
            html: reportsPage(index === 1 ? "30 days ▾" : undefined),
            live: true,
          },
        ]),
      ),
    ),
  after: () =>
    void import("@/features/compare/ArenaPreviewDialog").then((all) =>
      all.arenaPreviewDialog.show({
        groupId: "group-1",
        runs: RUNS.map((run) => ({ session: run, name: run.model ?? "default" })),
      }),
    ),
})

const CANDIDATES: ReadonlyArray<MergeSimulationCandidate> = [
  ["main", null, []],
  ["humanity/51b0-reports-range", "Let the reports page pick its date range", ["src/range.ts"]],
  ["humanity/a41c-refactor-auth", "Refactor auth middleware to use sessions", []],
  ["humanity/e81a-flaky-picker", "Fix flaky date picker test", []],
  ["spike/new-charts", null, []],
].map(([branch, sessionTitle, uncommittedFiles], index) => ({
  branch: branch as string,
  commit: `${index}f3a9c1d2e`,
  isDefault: index === 0,
  isCurrent: index === 0,
  sessionId: null,
  sessionTitle: sessionTitle as string | null,
  uncommittedFiles: uncommittedFiles as ReadonlyArray<string>,
}))

const PICKED = CANDIDATES.slice(1, 3)

const CLEAN_MERGE: MergeSimulation = {
  id: "merge-1",
  projectId: ProjectId.make(ACME),
  targetBranch: "main",
  targetCommit: "0f3a9c1d2e",
  targetUncommittedFiles: [],
  branches: PICKED.map(({ branch, commit }) => ({
    branch,
    commit,
    sessionId: null,
    uncommittedFiles: [],
  })),
  status: "passed",
  stale: true,
  movedBranches: ["main"],
  steps: PICKED.map(({ branch, commit }) => ({
    branch,
    commit,
    outcome: "merged" as const,
    conflictingFiles: [],
    detail: null,
  })),
  baseline: [],
  suites: [],
  combinations: [],
  error: null,
  startedAt: at(-30),
  endedAt: at(-29),
}

const FAILED_MERGE: MergeSimulation = {
  ...CLEAN_MERGE,
  id: "merge-2",
  status: "checks_failed",
  stale: false,
  movedBranches: [],
  branches: PICKED.map(({ branch, commit, uncommittedFiles }) => ({
    branch,
    commit,
    sessionId: null,
    uncommittedFiles,
  })),
  suites: [
    {
      suite: "test",
      result: {
        suite: "test",
        terminalId: null,
        command: "npm test",
        outcome: "failed",
        exitCode: 1,
        durationMs: 8_400,
        output: "FAIL src/server/app.test.ts\n  expected 200, got 401 for /reports?days=30",
      },
      cause: "combination_only",
      baselineOutcome: "passed",
      individualOutcomes: PICKED.map(({ branch }) => ({ branch, outcome: "passed" as const })),
    },
  ],
}

const tryingMerges = (before: ReadonlyArray<MergeSimulation>): Scenario => {
  const scenario = inThread(
    () =>
      void import("@/features/layout/appPanelState").then((all) =>
        all.appPanel.show({
          kind: "merge",
          projectId: ProjectId.make(ACME),
          branches: PICKED.map(({ branch }) => branch),
          fromMap: true,
        }),
      ),
  )
  let tries = before
  const start = () => {
    tries = [
      { ...CLEAN_MERGE, id: "merge-3", status: "running", stale: false, steps: [] },
      ...before,
    ]
    setTimeout(() => (tries = [{ ...FAILED_MERGE, id: "merge-3" }, ...before]), 2000)
    return value(tries[0])
  }
  return {
    ...scenario,
    handlers: {
      ...scenario.handlers,
      "Git.simulationCandidates": () => value(CANDIDATES),
      "Git.listSimulations": () => value(tries),
      "Git.runMergeSimulation": start,
    },
  }
}

export const evidenceScenarios: Readonly<Record<string, Scenario>> = {
  "home-since-away": { ...inThread(), path: "/" },
  "home-since-away-long": {
    ...inThread(),
    path: "/",
    handlers: {
      ...inThread().handlers,
      "Briefing.get": () =>
        value({
          acknowledgedAt: at(-120),
          entries: Array.from({ length: 4 }, (_, round) =>
            NEWS.map((each) => ({ ...each, id: `${each.id}-${round}` })),
          ).flat(),
        }),
      "Briefing.acknowledge": () => value({ acknowledgedAt: at(0), entries: [] }),
    },
  },
  replay: inThread(
    () =>
      void import("@/features/replay/atoms").then((all) => all.openReplay({ sessionId: THREAD })),
  ),
  "visual-checks": inThread(
    () =>
      void import("@/features/visual/atoms").then((all) =>
        all.visualPanel.show({ sessionId: THREAD }),
      ),
  ),
  "activity-map": inThread(
    () =>
      void import("@/features/layout/appPanelState").then((all) =>
        all.appPanel.show({ kind: "activity", projectId: ProjectId.make(ACME) }),
      ),
  ),
  "import-conversation": inThread(
    () =>
      void import("@/features/layout/appPanelState").then((all) =>
        all.appPanel.show({ kind: "import", projectId: ProjectId.make(ACME) }),
      ),
  ),
  "bug-report": inThread(
    () =>
      void import("@/features/bug-report/request").then((all) =>
        all.bugReportPanel.show({
          sessionId: THREAD,
          from: {
            title: "test fails",
            steps: "1. Run `npm test`",
            errors: "FAIL src/reports/range.ts:2:3 token=abcdef1234567890abcdef",
          },
        }),
      ),
  ),
  "context-inspector": inThread(
    () =>
      void import("@/features/session/contextParts").then((all) =>
        all.contextInspector.show({ sessionId: THREAD }),
      ),
  ),
  "prompt-templates": { ...inThread(), handlers: { ...inThread().handlers, ...savedTemplates() } },
  "prompt-templates-home": {
    ...inThread(),
    path: "/",
    handlers: { ...inThread().handlers, ...savedTemplates() },
  },
  "settings-templates": settings("templates"),
  "settings-memory": settings("memory", ACME),
  "settings-outcomes": settings("outcomes"),
  "focus-mode": inThread(
    () => void import("@/features/focus/focusState").then((all) => all.setFocusMode(true)),
  ),
  "compare-review": {
    ...compareRuns,
    handlers: {
      ...compareRuns.handlers,
      "ArenaReview.preview": () =>
        value({
          provider: "claude-code",
          model: null,
          accountName: "Default login",
          prompt: "Compare two changes made for the same request.",
          tokens: 12,
          included: ["The request", "Both diffs"],
          omitted: ["package-lock.json"],
        }),
      "ArenaReview.list": () =>
        value([
          {
            id: "review",
            groupId: "group-1",
            sessionId: null,
            status: null,
            provider: "codex",
            model: null,
            opinion:
              "Run A keeps the limit in one place. Run B repeats it, so **A** is easier to keep.",
            outdated: true,
            createdAt: at(-1),
          },
        ]),
    },
  },
  "arena-previews": arenaPreviews(RUNS.length),
  "arena-previews-one-missing": arenaPreviews(RUNS.length - 1),
  "merge-branches": tryingMerges([]),
  "merge-tried": tryingMerges([FAILED_MERGE, CLEAN_MERGE]),
}
