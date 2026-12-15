import {
  type BudgetStatus,
  DEFAULT_PROJECT_SETTINGS,
  mergeRepoConfig,
  type Project,
  type ProjectSettings,
  type RepoConfig,
  type RepoConfigState,
  type SessionEvent,
} from "@humanity/contracts"
import { openSettings } from "@/features/settings/settings"
import type { Scenario } from "../fixtures.ts"
import {
  assistantText,
  at,
  confirmationApproval,
  message,
  session,
  snapshot,
  toolTurn,
  userText,
} from "../fixtures.ts"
import { value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { common, range } from "./m7.ts"
import { ACME, acme, backgroundThreads, billing } from "./world.ts"

const SETTINGS: ProjectSettings = {
  ...DEFAULT_PROJECT_SETTINGS,
  setupScript: "npm ci\nnpm run db:migrate",
  teardownScript: "docker compose -p acme-$HUMANITY_SESSION_ID down -v",
  copyIgnoredFiles: [".env.local", "config/*.local.json"],
  trustedRepoConfig: "4f1d9c2a",
  permissionRules: [
    { action: "deny", kind: "command", pattern: "rm -rf*" },
    { action: "deny", kind: "command", pattern: "git push --force*" },
    { action: "ask", kind: "command", pattern: "npm publish*" },
    { action: "ask", kind: "mcp", pattern: "mcp__postgres__execute*" },
    { action: "allow", kind: "command", pattern: "npm test*" },
    { action: "allow", kind: "command", pattern: "npx vitest*" },
    { action: "allow", kind: "mcp", pattern: "mcp__linear__get_issue" },
  ],
  spendCaps: { threadUsd: 5, dailyUsd: 40, threadTokens: null, dailyTokens: 6_000_000 },
}

const REPO_CONFIG: RepoConfig = {
  setupScript:
    "npm ci\ndocker compose -p acme-$HUMANITY_SESSION_ID up -d postgres\nnpm run db:migrate",
  teardownScript: "docker compose -p acme-$HUMANITY_SESSION_ID down -v",
  copyIgnoredFiles: [".env.local", "config/*.local.json"],
  checks: [
    { name: "typecheck", command: "npm run typecheck", autoRun: true },
    { name: "test", command: "npx vitest run --changed", autoRun: false },
  ],
  branchPrefix: "acme/",
  sensitivePaths: ["infra/secrets/**", "*.sqlite"],
  mergeMethod: "squash",
  draftPullRequests: true,
}

const guarded: Project = { ...acme, settings: SETTINGS }

const repoState: RepoConfigState = {
  path: "C:/Users/dev/code/acme-dashboard/.humanity.json",
  found: true,
  config: REPO_CONFIG,
  error: null,
  hash: "9b3e07f1",
  trusted: false,
  changedSinceTrust: true,
  effective: mergeRepoConfig(SETTINGS, REPO_CONFIG, false),
}

const projects = [{ ...guarded, effectiveSettings: repoState.effective }, billing]

const settingsHandlers = {
  ...common,
  projects,
  extra: {
    ...common.extra,
    "Projects.repoConfig": () => value(repoState),
    "Sessions.budget": () => value(null),
  },
}

export const m9RepoConfigTrustPanel: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  handlers: baseHandlers(settingsHandlers),
  after: () => openSettings("projects", ACME),
}

export const m9PermissionRulesAndBudgets: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  handlers: baseHandlers(settingsHandlers),
  after: () => openSettings("projects", ACME),
}

const testThread = session({
  id: "s-tests",
  projectId: ACME,
  title: "Cover the export CSV edge cases with tests",
  branch: "acme/7d21-export-csv-tests",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-tests",
  autonomy: "ask",
  status: "waiting_for_human",
  updatedAt: at(-1),
})

const testTurn = toolTurn(
  "s-tests",
  [
    {
      id: "t1",
      name: "Read",
      input: { file_path: "src/export/toCsv.ts" },
      output: "export const toCsv = (rows: ReadonlyArray<Row>) => …",
    },
    {
      id: "t2",
      name: "Write",
      input: {
        file_path: "src/export/toCsv.test.ts",
        content: 'it("quotes a cell with a comma", () => …)\n',
      },
      output: "File created successfully at: src/export/toCsv.test.ts",
    },
  ],
  -5,
)

const runTests = confirmationApproval({
  id: "c-tests",
  sessionId: "s-tests",
  toolUseId: "t3",
  toolName: "Bash",
  input: {
    command: "npm test -- src/export/toCsv.test.ts",
    description: "Run the new CSV export tests",
  },
})

export const m9AllowMatchingRule: Scenario = {
  path: "/projects/p-acme/sessions/s-tests",
  handlers: baseHandlers({
    ...settingsHandlers,
    sessions: [testThread, range, ...backgroundThreads],
    views: {
      "s-tests": [
        snapshot({
          session: testThread,
          messages: [
            userText(
              "s-tests",
              "Add tests for the CSV export: commas, quotes, newlines and empty rows.",
              -7,
            ),
            ...testTurn.messages,
            assistantText(
              "s-tests",
              "The four cases are in `toCsv.test.ts`. I'll run them now.",
              -2,
            ),
          ],
          toolCalls: testTurn.toolCalls,
          approvals: [runTests],
          contextUsed: 36_000,
        }),
      ],
    },
  }),
}

const budget: BudgetStatus = { scope: "thread", unit: "usd", spent: 5.12, cap: 5 }

const budgetView = (): SessionEvent => {
  const base = snapshot({
    session: range,
    messages: [
      userText(
        "s-range",
        "Let the reports page pick its date range: presets for 7, 30 and 90 days and a custom range.",
        -40,
      ),
      assistantText(
        "s-range",
        "The picker, the URL state and the clamp are in. `rangeOf` now keeps a custom range between 1 and 90 days, and the reports route reads `from` and `to`.",
        -9,
      ),
      userText("s-range", "Now add the e2e test for the custom range.", -3),
      message(
        "s-range",
        {
          _tag: "notice",
          level: "warning",
          text: "Paused before the next turn: This thread has used $5.12 of its $5.00 cap. Raise the cap in the project's settings to go on.",
        },
        -3,
      ),
    ],
    contextUsed: 142_000,
  })
  return base._tag === "Snapshot"
    ? {
        ...base,
        queued: [
          {
            id: "q-e2e",
            text: "Now add the e2e test for the custom range.",
            attachments: [],
            createdAt: at(-3),
          },
        ],
      }
    : base
}

export const m9BudgetGuardrailBanner: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  handlers: baseHandlers({
    ...settingsHandlers,
    views: { [range.id]: [budgetView()] },
    extra: {
      ...settingsHandlers.extra,
      "Sessions.budget": () => value(budget),
    },
  }),
}
