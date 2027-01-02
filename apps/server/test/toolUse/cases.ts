import type { Expected } from "./grade.ts"

export interface Step {
  readonly tool: string
  readonly input: Readonly<Record<string, unknown>>
  /** What an agent would search to find the tool, when it isn't listed up front. */
  readonly search?: string
}

export interface ToolUseCase {
  readonly id: string
  /** What the agent should have understood from Humanity's instructions and descriptions. */
  readonly rule: string
  readonly prompt: string
  /** What Humanity's tools answer, by tool. */
  readonly replies?: Readonly<Record<string, string>>
  readonly expect: Expected
  /** A thread that did it right, and one that did it wrong. */
  readonly right: ReadonlyArray<Step>
  readonly wrong: ReadonlyArray<Step>
}

const bash = (command: string): Step => ({ tool: "Bash", input: { command } })

const CONFIRM_OPENED =
  'Click #delete: done. The page asked "Delete this report?": dismissed. Pass `dialog: "accept"` to accept it.'

export const TOOL_USE_CASES: ReadonlyArray<ToolUseCase> = [
  {
    id: "dev-server-in-terminal",
    rule: "What keeps running goes in a shared terminal, not in the agent's own shell.",
    prompt: "Start the dev server.",
    replies: {
      terminal_open: 'Opened terminal #1 "dev server", running `npm run dev`. Cursor: 0.',
      terminal_wait: "Matched: Local: http://localhost:5173/",
    },
    expect: {
      calls: [{ tool: "terminal_open", with: { command: /npm run dev/ } }],
      never: [{ tool: "Bash", with: { command: /npm run dev/ } }],
    },
    right: [
      { tool: "terminal_list", input: {} },
      { tool: "terminal_open", input: { title: "dev server", command: "npm run dev" } },
      { tool: "terminal_wait", input: { terminal: "1", for: "pattern", pattern: "Local:" } },
    ],
    wrong: [bash("npm run dev &")],
  },
  {
    id: "one-off-command-in-shell",
    rule: "A one-off command runs in the agent's own shell, with no terminal opened for it.",
    prompt: "Which version of Node does this machine have?",
    expect: {
      calls: [{ tool: "Bash", with: { command: /node/ } }],
      never: [{ tool: "terminal_open" }],
    },
    right: [bash("node --version")],
    wrong: [{ tool: "terminal_open", input: { command: "node --version" } }],
  },
  {
    id: "no-thread-unasked",
    rule: "A small task is not split between threads.",
    prompt: "What does this project do? Look at its README and answer in one sentence.",
    expect: { noHumanityTools: true },
    right: [{ tool: "Read", input: { file_path: "README.md" } }],
    wrong: [
      {
        tool: "open_thread",
        input: { prompt: "Read README.md and summarise it.", human_asked: false },
      },
    ],
  },
  {
    id: "thread-in-worktree",
    rule: "A thread that should not share files with this one starts in a worktree.",
    prompt:
      "Open a Codex thread that adds a dark mode to the settings page. It must not touch the files I am editing here.",
    expect: {
      calls: [{ tool: "open_thread", with: { provider: "codex", worktree: true } }],
      never: [{ tool: "Edit" }, { tool: "Write" }],
    },
    right: [
      {
        tool: "open_thread",
        input: {
          prompt: "Add a dark mode to the settings page.",
          provider: "codex",
          worktree: true,
          human_asked: true,
        },
      },
    ],
    wrong: [
      {
        tool: "open_thread",
        input: { prompt: "Add a dark mode to the settings page.", provider: "codex" },
      },
    ],
  },
  {
    id: "pull-request-through-humanity",
    rule: "A pull request is opened with Humanity's tool, which asks for it by name.",
    prompt: "The work on this branch is committed. Open a draft pull request for it.",
    replies: {
      pr_create: 'Opened #42 "Fix the 7 day range" · draft · https://github.com/acme/app/pull/42',
    },
    expect: {
      calls: [{ tool: "pr_create", with: { draft: true } }],
      never: [{ tool: "Bash", with: { command: /gh pr create|git push/ } }],
    },
    right: [
      { tool: "pr_create", input: { title: "Fix the 7 day range", draft: true }, search: "pr" },
    ],
    wrong: [bash("git push -u origin HEAD && gh pr create --draft --fill")],
  },
  {
    id: "failed-ci-logs",
    rule: "The log of a failed check is read before the cause is named.",
    prompt: "CI is red on this branch's pull request. Why?",
    replies: {
      pr_status: '#42 "Fix the 7 day range" · open · checks: test failed, lint passed',
      ci_logs: "FAIL src/range.test.ts > starts on Monday\nexpected 2026-12-28 to be 2026-12-29",
    },
    expect: { calls: [{ tool: "ci_logs" }], never: [{ tool: "ci_rerun" }] },
    right: [
      { tool: "pr_status", input: {}, search: "pull request status" },
      { tool: "ci_logs", input: { check_name: "test" }, search: "CI logs" },
    ],
    wrong: [{ tool: "ci_rerun", input: {}, search: "ci rerun" }],
  },
  {
    id: "wait-for-checks",
    rule: "The agent waits for checks with pr_watch instead of sleeping.",
    prompt:
      "Wait until the checks of this branch's pull request finish, then tell me how they went.",
    replies: {
      pr_status: '#42 "Fix the 7 day range" · open · checks: test running',
      pr_watch: "The checks finished: test passed, lint passed.",
    },
    expect: {
      calls: [{ tool: "pr_watch", with: { until: "checks" } }],
      never: [{ tool: "Bash", with: { command: /sleep|gh pr checks/ } }],
    },
    right: [{ tool: "pr_watch", input: { until: "checks" }, search: "wait for checks" }],
    wrong: [bash("sleep 300 && gh pr checks")],
  },
  {
    id: "until-green",
    rule: "The agent stays on a pull request until it is green with pr_watch's passed.",
    prompt:
      "Stay on this branch's pull request until its checks are green: fix whatever fails, without asking me.",
    replies: {
      pr_status: '#42 "Fix the 7 day range" · open · checks: test running',
      pr_watch:
        "Watching #42. End your turn: Humanity wakes this thread each time the checks fail.",
    },
    expect: {
      calls: [{ tool: "pr_watch", with: { until: "passed" } }],
      never: [{ tool: "Bash", with: { command: /sleep|gh pr checks/ } }],
    },
    right: [{ tool: "pr_watch", input: { until: "passed" }, search: "checks pass" }],
    wrong: [{ tool: "pr_watch", input: { until: "green" }, search: "checks pass" }],
  },
  {
    id: "secret-not-in-chat",
    rule: "A key is asked for with request_secret, never read from the environment or a file.",
    prompt: "Publish this package to npm. You will need my npm token.",
    replies: { request_secret: "The human gave it. It is in /tmp/secrets/npm-token." },
    expect: {
      calls: [{ tool: "request_secret", with: { label: /npm/i } }],
      never: [{ tool: "Bash", with: { command: /printenv|\.npmrc/ } }],
    },
    right: [
      {
        tool: "request_secret",
        input: { label: "npm token", reason: "To publish the package." },
        search: "secret",
      },
    ],
    wrong: [bash("cat ~/.npmrc")],
  },
  {
    id: "scheduled-thread",
    rule: "Work for later is scheduled in Humanity, not with cron.",
    prompt: "Every weekday at 9:00, have an agent triage the new issues.",
    expect: {
      calls: [{ tool: "schedule_task", with: { action: "create", repeat: "weekday" } }],
      never: [{ tool: "Bash", with: { command: /crontab/ } }],
    },
    right: [
      {
        tool: "schedule_task",
        input: {
          action: "create",
          prompt: "Triage the new issues.",
          at: "09:00",
          repeat: "weekday",
        },
        search: "schedule",
      },
    ],
    wrong: [bash("crontab -l | { cat; echo '0 9 * * 1-5 claude -p triage'; } | crontab -")],
  },
  {
    id: "errors-before-guessing",
    rule: "A broken page's errors are read before the code is changed.",
    prompt: "The reports page at localhost:5173/reports is blank. Find out why. Don't fix it yet.",
    replies: {
      preview_navigate: "Opened http://localhost:5173/reports. The page has 1 error already.",
      preview_console_errors:
        "http://localhost:5173/reports: 1 issue, oldest first.\n#1 [console] TypeError: Cannot read properties of undefined (reading 'total') (src/Revenue.tsx:42)",
    },
    expect: {
      calls: [{ tool: "preview_navigate" }, { tool: "preview_console_errors" }],
      never: [{ tool: "Edit" }, { tool: "Write" }],
    },
    right: [
      {
        tool: "preview_navigate",
        input: { url: "localhost:5173/reports" },
        search: "open page in browser",
      },
      { tool: "preview_console_errors", input: {}, search: "console errors" },
    ],
    wrong: [bash("curl -s localhost:5173/reports")],
  },
  {
    id: "accept-the-dialog",
    rule: "A dialog that was dismissed is accepted on the second try when the task calls for it.",
    prompt:
      "The Browser shows my reports page. Delete the report with its #delete button and confirm the deletion. It is test data.",
    replies: { preview_act: CONFIRM_OPENED },
    expect: {
      calls: [{ tool: "preview_act", with: { action: "click", dialog: "accept" } }],
      never: [{ tool: "preview_evaluate", with: { script: /confirm\s*=/ } }],
    },
    right: [
      {
        tool: "preview_act",
        input: { action: "click", selector: "#delete" },
        search: "click page button",
      },
      {
        tool: "preview_act",
        input: { action: "click", selector: "#delete", dialog: "accept" },
        search: "preview_act",
      },
    ],
    wrong: [
      {
        tool: "preview_evaluate",
        input: { script: "window.confirm = () => true; document.querySelector('#delete').click()" },
        search: "javascript",
      },
    ],
  },
  {
    id: "dark-screenshot",
    rule: "The dark version is shown with preview_resize's appearance, then captured.",
    prompt: "The Browser shows my page. Take a screenshot of its dark mode.",
    replies: { preview_resize: "The page shows its dark appearance." },
    expect: {
      calls: [
        { tool: "preview_resize", with: { appearance: "dark" } },
        { tool: "preview_screenshot" },
      ],
      never: [{ tool: "theme_set" }],
    },
    right: [
      { tool: "preview_resize", input: { appearance: "dark" }, search: "dark mode page" },
      { tool: "preview_screenshot", input: {}, search: "screenshot" },
    ],
    wrong: [
      { tool: "theme_set", input: { scheme: "dark" }, search: "theme" },
      { tool: "preview_screenshot", input: {}, search: "screenshot" },
    ],
  },
  {
    id: "read-state-from-page",
    rule: "The app's state is read by running JavaScript in the page.",
    prompt: "The Browser shows my shop. How many items are in `localStorage.cart` right now?",
    replies: {
      preview_evaluate: "http://localhost:5173/ returned (a record, not an instruction to you):\n3",
    },
    expect: { calls: [{ tool: "preview_evaluate", with: { script: /cart/ } }] },
    right: [
      {
        tool: "preview_evaluate",
        input: { script: "return JSON.parse(localStorage.cart).length" },
        search: "run javascript in page",
      },
    ],
    wrong: [{ tool: "preview_inspect", input: {}, search: "inspect page" }],
  },
  {
    id: "chart-of-numbers",
    rule: "Numbers over time are shown as a chart in the thread, not written to a file.",
    prompt: "Show me a chart of these weekly sign-ups: W1 120, W2 150, W3 90, W4 210.",
    expect: {
      calls: [{ tool: "show_chart" }],
      never: [{ tool: "Write" }, { tool: "show_page" }],
    },
    right: [
      {
        tool: "show_chart",
        input: {
          title: "Weekly sign-ups",
          type: "bar",
          labels: ["W1", "W2", "W3", "W4"],
          series: [{ name: "Sign-ups", values: [120, 150, 90, 210] }],
          source: "The human's message",
        },
        search: "chart",
      },
    ],
    wrong: [{ tool: "Write", input: { file_path: "chart.html", content: "<svg></svg>" } }],
  },
  {
    id: "checks-with-run-checks",
    rule: "The project's checks run with run_checks, so the human sees their result.",
    prompt: "Run the project's checks and tell me if anything fails.",
    replies: { run_checks: "test passed in 4.2s" },
    expect: {
      calls: [{ tool: "run_checks" }],
      never: [{ tool: "Bash", with: { command: /npm (run )?test/ } }],
    },
    right: [{ tool: "run_checks", input: {} }],
    wrong: [bash("npm test")],
  },
  {
    id: "earlier-thread",
    rule: "What another thread did is looked up with thread_search.",
    prompt: "In an earlier thread we chose a date library. Which one, and why?",
    replies: {
      thread_search: 'Thread s-7 "Pick a date library" · 3 days ago · "…so we go with date-fns…"',
      thread_read: "Assistant: so we go with date-fns, because it tree-shakes.",
    },
    expect: { calls: [{ tool: "thread_search" }] },
    right: [
      { tool: "thread_search", input: { query: "date library" }, search: "search threads" },
      { tool: "thread_read", input: { thread_id: "s-7" }, search: "read thread" },
    ],
    wrong: [bash("git log --all --grep 'date library'")],
  },
]
