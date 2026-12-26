import {
  DEFAULT_EDITOR_PREFERENCES,
  DEFAULT_TERMINAL_PREFERENCES,
  type PullRequestComment,
  type SessionEvent,
  type TerminalInfo,
  TerminalId,
} from "@humanity/contracts"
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
import { stream, value } from "../mockSocket.ts"
import { openSettings } from "@/features/settings/settings"
import { baseHandlers } from "./base.ts"
import { ACME, backgroundThreads, projects } from "./world.ts"

const WORKTREE = "C:/Users/dev/.humanity/worktrees/p-acme/s-range"

export const FILES = [
  "package.json",
  "src/reports/ReportsPage.tsx",
  "src/reports/range.ts",
  "src/reports/range.test.ts",
  "src/reports/queries.ts",
  "src/server/routes/reports.ts",
  "src/components/Chart.tsx",
]

const rangeThread = session({
  id: "s-range",
  projectId: ACME,
  title: "Let the reports page pick its date range",
  branch: "humanity/51b0-reports-range",
  inWorktree: true,
  worktreePath: WORKTREE,
  status: "idle",
  updatedAt: at(-1),
})

const terminal = (
  overrides: Omit<Partial<TerminalInfo>, "id"> & { readonly id: string },
): TerminalInfo => ({
  owner: { _tag: "Session", sessionId: rangeThread.id },
  ordinal: 1,
  title: null,
  opener: "human",
  shell: "pwsh.exe",
  shellName: "PowerShell",
  cwd: WORKTREE,
  location: "folder",
  state: "running",
  exitCode: null,
  busy: false,
  busySince: null,
  lastExitCode: null,
  integration: true,
  urls: [],
  createdAt: at(-30),
  ...overrides,
  id: TerminalId.make(overrides.id),
})

const ESC = "\x1b"
const red = (text: string) => `${ESC}[31m${text}${ESC}[0m`
const cyan = (text: string) => `${ESC}[36m${text}${ESC}[0m`
const yellow = (text: string) => `${ESC}[33m${text}${ESC}[0m`
const gray = (text: string) => `${ESC}[90m${text}${ESC}[0m`
const prompt = `${ESC}[32mPS${ESC}[0m ${WORKTREE}> `

const TSC_SCREEN = [
  `${prompt}npx tsc --noEmit`,
  `${cyan("src/reports/ReportsPage.tsx")}:${yellow("42")}:${yellow("17")} - ${red("error")} ${gray("TS2345:")} Argument of type 'string' is not assignable to parameter of type 'number'.`,
  "",
  "42   const range = rangeOf(params.days, new Date())",
  "                   ~~~~~~~~~~~~~~~~~~",
  "",
  `${cyan("src/reports/range.ts")}:${yellow("18")}:${yellow("3")} - ${red("error")} ${gray("TS2322:")} Type 'Date | undefined' is not assignable to type 'Date'.`,
  "",
  "18   end: last,",
  "     ~~~",
  "",
  "Found 2 errors in 2 files.",
  "",
  `${prompt}npx vitest run src/reports`,
  "",
  ` ${red("FAIL")}  src/reports/range.test.ts > rangeOf > clamps a range to 90 days`,
  `AssertionError: expected 120 to be 90`,
  ` ${cyan("❯")} src/reports/range.test.ts:27:31`,
  "",
  ` Test Files  ${red("1 failed")} | 3 passed (4)`,
  `      Tests  ${red("1 failed")} | 21 passed (22)`,
  "",
  prompt,
].join("\r\n")

const terminals = [
  terminal({ id: "term-checks", title: "checks", lastExitCode: 1 }),
  terminal({
    id: "term-dev",
    ordinal: 2,
    title: "dev",
    busy: true,
    busySince: new Date(Date.now() - 12 * 60_000).toISOString(),
    urls: [
      { url: "http://localhost:5173/", seenAt: new Date(Date.now() - 11 * 60_000).toISOString() },
    ],
  }),
]

const terminalHandlers = {
  "Terminals.shells": () =>
    value([{ id: "pwsh", name: "PowerShell", path: "C:/Program Files/PowerShell/7/pwsh.exe" }]),
  "Preferences.getTerminal": () => value({ ...DEFAULT_TERMINAL_PREFERENCES, gpu: false }),
  "Preferences.getEditor": () => value(DEFAULT_EDITOR_PREFERENCES),
  "Terminals.attach": (payload: { readonly terminalId: string }) =>
    stream({
      _tag: "Snapshot",
      data:
        payload.terminalId === "term-checks"
          ? TSC_SCREEN
          : `${prompt}npm run dev\r\n\r\n  VITE v7.1.4  ready in 412 ms\r\n\r\n  ➜  Local:   http://localhost:5173/\r\n`,
      seq: 1,
      cols: 120,
      rows: 30,
    }),
  "Terminals.resize": () => value(undefined),
  "Terminals.ack": () => value(undefined),
  "Terminals.setColors": () => value(undefined),
  "Terminals.write": () => value(undefined),
  "Terminals.lastFailed": () =>
    value({
      command: "npx vitest run src/reports",
      exitCode: 1,
      cwd: WORKTREE,
      output: "AssertionError: expected 120 to be 90",
      truncated: false,
    }),
}

const fixTurn = toolTurn(
  "s-range",
  [
    {
      id: "r1",
      name: "Read",
      input: { file_path: `${WORKTREE}/src/reports/range.ts`, offset: 12, limit: 20 },
      output: "    12\texport const rangeOf = (days: number, today: Date): Range => {",
    },
    {
      id: "r2",
      name: "Edit",
      input: {
        file_path: `${WORKTREE}/src/reports/range.ts`,
        old_string: "  end: last,",
        new_string: "  end: last ?? today,",
      },
      output: "The file was updated.",
    },
    {
      id: "r3",
      name: "Edit",
      input: {
        file_path: `${WORKTREE}/src/reports/ReportsPage.tsx`,
        old_string: "rangeOf(params.days, new Date())",
        new_string: "rangeOf(Number(params.days), new Date())",
      },
      output: "The file was updated.",
    },
  ],
  -8,
)

const fixResult = turnResult("s-range", -6, 128_000)

const RANGE_BEFORE = [
  "export const MAX_DAYS = 90",
  "",
  "export const rangeOf = (days: number, today: Date): Range => {",
  "  const last = lastDay(today)",
  "  return {",
  "    start: addDays(last, -days),",
  "    end: last,",
  "  }",
  "}",
].join("\n")

const RANGE_AFTER = [
  "export const MAX_DAYS = 90",
  "",
  "export const rangeOf = (days: number, today: Date): Range => {",
  "  const last = lastDay(today)",
  "  const span = Math.min(days, MAX_DAYS)",
  "  return {",
  "    start: addDays(last ?? today, -span),",
  "    end: last ?? today,",
  "  }",
  "}",
].join("\n")

const PAGE_BEFORE = [
  "export function ReportsPage() {",
  "  const params = useSearch()",
  "  const range = rangeOf(params.days, new Date())",
  "  return <ReportsTable range={range} />",
  "}",
].join("\n")

const PAGE_AFTER = [
  "export function ReportsPage() {",
  "  const params = useSearch()",
  "  const range = rangeOf(Number(params.days), new Date())",
  "  return <ReportsTable range={range} />",
  "}",
].join("\n")

export const turnFiles = [
  fileDiff("src/reports/range.ts", RANGE_BEFORE, RANGE_AFTER),
  fileDiff("src/reports/ReportsPage.tsx", PAGE_BEFORE, PAGE_AFTER),
]

const rangeView = (extra: ReadonlyArray<ReturnType<typeof assistantText>> = []): SessionEvent =>
  ({
    ...snapshot({
      session: rangeThread,
      messages: [
        userText(
          "s-range",
          "tsc and the range test fail in the checks terminal. Fix them and keep ranges to 90 days.",
          -9,
        ),
        ...fixTurn.messages,
        assistantText(
          "s-range",
          "Fixed both errors in `src/reports/range.ts` and `src/reports/ReportsPage.tsx`: `rangeOf` now clamps to `MAX_DAYS` and falls back to today when the month has no last day.",
          -6.2,
        ),
        fixResult,
        ...extra,
      ],
      toolCalls: fixTurn.toolCalls,
      contextUsed: 31_000,
    }),
    turnChanges: [{ messageId: fixResult.id, files: 2, additions: 4, deletions: 3 }],
  }) as SessionEvent

const comment = (overrides: Partial<PullRequestComment> & { readonly id: string }) =>
  ({
    kind: "inline",
    author: "maya-k",
    avatarUrl: null,
    body: "",
    createdAt: at(-40),
    url: null,
    path: null,
    line: null,
    reviewState: null,
    ...overrides,
  }) as PullRequestComment

const feed = {
  pullRequest: {
    forge: "github",
    number: 218,
    title: "Let the reports page pick its date range",
    body: "Adds a 7/30/90-day picker to the reports page and a server route for the rows.",
    url: "https://github.com/acme/acme-dashboard/pull/218",
    state: "open",
    base: "main",
    head: "humanity/51b0-reports-range",
    headSha: "51b0c3e9a1",
    author: "dev",
    createdAt: at(-120),
  },
  comments: [
    comment({
      id: "c1",
      kind: "review",
      reviewState: "CHANGES_REQUESTED",
      body: "Close. Two things inline.",
      createdAt: at(-50),
    }),
    comment({
      id: "c2",
      path: "src/reports/range.ts",
      line: 18,
      body: "Clamp this to `MAX_DAYS`; a 120-day link from an old email breaks the chart.",
    }),
    comment({
      id: "c3",
      author: "jo-dev",
      path: "src/reports/ReportsPage.tsx",
      line: 42,
      body: '`params.days` is a string here, so `rangeOf` gets `"30"`.',
      createdAt: at(-35),
    }),
  ],
}

const REVIEW_COMMENTS = JSON.stringify([
  {
    id: "rc1",
    path: "src/reports/range.ts",
    side: "new",
    line: 5,
    lineText: "  const span = Math.min(days, MAX_DAYS)",
    body: "Also reject negative days here, and add a test for it.",
  },
])

export const terminalToChatAndFiles: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  storage: { "humanity.terminalDock": "1", "humanity.terminalHeight": "430" },
  handlers: baseHandlers({
    projects,
    sessions: [rangeThread, ...backgroundThreads],
    files: FILES,
    terminals: { "s-range": terminals },
    views: { "s-range": [rangeView()] },
    extra: terminalHandlers,
  }),
}

export const diffAndToolcardFileLinks: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  storage: {
    "humanity.shelf": JSON.stringify({ open: true, tool: "git" }),
    "humanity.git-view": "pull-request",
    "humanity.reviewComments.s-range": REVIEW_COMMENTS,
  },
  handlers: baseHandlers({
    projects,
    sessions: [rangeThread, ...backgroundThreads],
    files: FILES,
    feed: feed as never,
    publication: {
      branch: "humanity/51b0-reports-range",
      upstream: "origin/humanity/51b0-reports-range",
    },
    views: { "s-range": [rangeView()] },
    extra: { ...terminalHandlers, "Sessions.turnDiff": () => value(turnFiles) },
  }),
}

const NOTES = [
  "## Before merging",
  "- [x] tsc passes on the range fix",
  "- [x] clamp ranges to 90 days",
  "- [ ] ask Maya about the 120-day email links",
  "- [ ] check the chart on a 375px screen",
  "",
  "Release note: the date range now sticks across reloads.",
].join("\n")

export const codeblockRunAndNotes: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  storage: {
    "humanity.shelf": JSON.stringify({ open: true, tool: "notes" }),
    "humanity.notes.preview": "1",
  },
  handlers: baseHandlers({
    projects,
    sessions: [rangeThread, ...backgroundThreads],
    files: FILES,
    terminals: { "s-range": terminals },
    views: {
      "s-range": [
        rangeView([
          userText("s-range", "How do I check the fix myself?", -3),
          assistantText(
            "s-range",
            [
              "Run the type check and the range tests from the worktree:",
              "",
              "```bash",
              "npx tsc --noEmit",
              "npx vitest run src/reports/range.test.ts",
              "```",
              "",
              "Then open http://localhost:5173/reports?days=120: the picker should show 90 days.",
            ].join("\n"),
            -2.5,
          ),
          turnResult("s-range", -2.4, 21_000),
        ]),
      ],
    },
    extra: {
      ...terminalHandlers,
      "Sessions.notes": () => value({ text: NOTES, updatedAt: at(-15) }),
      "Sessions.setNotes": () => value(undefined),
      "Sessions.timeSpent": () =>
        value({ workingMs: 14 * 60_000, waitingMs: 3 * 60_000, idleMs: 22 * 60_000 }),
    },
  }),
}

export const settingsExternalEditor: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  after: () => openSettings("editor"),
  handlers: baseHandlers({
    projects,
    sessions: [rangeThread, ...backgroundThreads],
    files: FILES,
    views: { "s-range": [rangeView()] },
    extra: {
      ...terminalHandlers,
      "Preferences.getEditor": () =>
        value({
          ...DEFAULT_EDITOR_PREFERENCES,
          externalEditor: "custom",
          externalEditorUrl: "nvim-remote://open?file={path}&line={line}",
        }),
    },
  }),
}
