import { setPageErrorCount } from "@/features/browser/pageErrors"
import { writeCommitDraft, writeComposerDraft } from "@/features/session/drafts"
import {
  assistantText,
  at,
  changeApproval,
  confirmationApproval,
  fileDiff,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  turnResult,
  userText,
} from "../fixtures.ts"
import { baseHandlers } from "./base.ts"
import { ACME, backgroundThreads, projects } from "./world.ts"

const MCP_BEFORE = `{
  "mcpServers": {
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp/"
    }
  }
}
`

const MCP_AFTER = `{
  "mcpServers": {
    "github": {
      "type": "http",
      "url": "https://api.githubcopilot.com/mcp/"
    },
    "posthog": {
      "type": "http",
      "url": "https://mcp.posthog.com/mcp",
      "headers": { "Authorization": "Bearer \${POSTHOG_PERSONAL_API_KEY}" }
    }
  }
}
`

const protectedThread = session({
  id: "s-mcp",
  projectId: ACME,
  title: "Wire PostHog funnels into the dashboard",
  branch: "humanity/9f2a-posthog-funnels",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-mcp",
  autonomy: "auto",
  status: "waiting_for_human",
  updatedAt: at(-1),
})

const protectedWork = toolTurn(
  "s-mcp",
  [
    {
      id: "t1",
      name: "Read",
      input: { file_path: "package.json" },
      output: '{ "name": "acme-dashboard" }',
    },
    {
      id: "t2",
      name: "Grep",
      input: { pattern: "trackEvent\\(", path: "src" },
      output: "src/analytics/track.ts\nsrc/pages/Checkout.tsx\nsrc/pages/Signup.tsx",
    },
    {
      id: "t3",
      name: "Edit",
      input: {
        file_path: "src/analytics/track.ts",
        old_string: "export const trackEvent = (name: string) =>",
        new_string:
          "export const trackEvent = (name: FunnelEvent, properties: EventProperties = {}) =>",
      },
      output: "The file src/analytics/track.ts has been updated.",
    },
    {
      id: "t4",
      name: "Write",
      input: { file_path: ".mcp.json", content: MCP_AFTER },
      status: "running",
    },
  ],
  -6,
)

export const protectedPath: Scenario = {
  path: "/projects/p-acme/sessions/s-mcp",
  handlers: baseHandlers({
    projects,
    sessions: [protectedThread, ...backgroundThreads],
    views: {
      "s-mcp": [
        snapshot({
          session: protectedThread,
          messages: [
            userText(
              "s-mcp",
              "Add the PostHog MCP server so you can query our signup funnel, then type the funnel events in src/analytics/track.ts.",
              -7,
            ),
            assistantText(
              "s-mcp",
              "I'll look at how events are tracked today, type them, then register PostHog's MCP server in `.mcp.json`.",
              -6.5,
            ),
            ...protectedWork.messages,
          ],
          toolCalls: protectedWork.toolCalls,
          approvals: [
            changeApproval({
              id: "change-mcp",
              sessionId: "s-mcp",
              toolUseId: "t4",
              toolName: "Write",
              filePath: ".mcp.json",
              original: MCP_BEFORE,
              proposed: MCP_AFTER,
            }),
          ],
          contextUsed: 61_000,
        }),
      ],
    },
  }),
}

const terminalThread = session({
  id: "s-repro",
  projectId: ACME,
  title: "Reproduce the 500 on /api/reports",
  branch: "fix/reports-500",
  autonomy: "ask",
  status: "waiting_for_human",
  updatedAt: at(-0.5),
})

const terminalWork = toolTurn(
  "s-repro",
  [
    {
      id: "r1",
      name: "mcp__humanity__terminal_list",
      input: {},
      output:
        '#1 "acme-dashboard" pwsh, C:/Users/dev/code/acme-dashboard, idle, last exit 0 (opened by the human)\n#2 "dev server" pwsh, C:/Users/dev/code/acme-dashboard, running npm run dev (opened by the human)',
    },
    {
      id: "r2",
      name: "mcp__humanity__terminal_read",
      input: { terminal: "2", max_lines: 40 },
      output:
        "  VITE v8.4.2  ready in 812 ms\n  ➜  Local:   http://localhost:5173/\n[api] GET /api/reports?range=30d 500 41ms\n[api] TypeError: Cannot read properties of undefined (reading 'rows')\n    at summarize (src/server/reports.ts:88:27)",
    },
    {
      id: "r3",
      name: "mcp__humanity__terminal_send",
      input: { terminal: "2", text: "curl -s localhost:5173/api/reports?range=7d | jq .error" },
      status: "running",
    },
  ],
  -4,
)

export const terminalPermission: Scenario = {
  path: "/projects/p-acme/sessions/s-repro",
  handlers: baseHandlers({
    projects,
    sessions: [terminalThread, ...backgroundThreads],
    views: {
      "s-repro": [
        snapshot({
          session: terminalThread,
          messages: [
            userText(
              "s-repro",
              "The reports page 500s for the 7 day range. Reproduce it with the dev server that's already running in my terminal.",
              -5,
            ),
            ...terminalWork.messages,
          ],
          toolCalls: terminalWork.toolCalls,
          approvals: [
            confirmationApproval({
              id: "confirm-send",
              sessionId: "s-repro",
              toolUseId: "r3",
              toolName: "TerminalSend",
              input: {
                command: "curl -s localhost:5173/api/reports?range=7d | jq .error",
                description: 'Typed into terminal #2 "dev server", then Enter',
                terminal: "#2",
              },
            }),
            confirmationApproval({
              id: "confirm-close",
              sessionId: "s-repro",
              toolUseId: "r4",
              toolName: "TerminalClose",
              input: {
                command: 'close terminal #1 "acme-dashboard"',
                description: "Closes a terminal the human opened, stopping what runs in it",
                terminal: "#1",
              },
            }),
          ],
          contextUsed: 34_000,
        }),
      ],
    },
  }),
}

const draftThread = session({
  id: "s-chart",
  projectId: ACME,
  title: "Fix the revenue chart's timezone drift",
  branch: "humanity/2c81-chart-timezone",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-chart",
  status: "idle",
  updatedAt: at(-3),
})

const draftWork = toolTurn(
  "s-chart",
  [
    { id: "c1", name: "Read", input: { file_path: "src/charts/RevenueChart.tsx" }, output: "…" },
    {
      id: "c2",
      name: "Edit",
      input: {
        file_path: "src/charts/RevenueChart.tsx",
        old_string: "new Date(point.day)",
        new_string: "parseISO(point.day)",
      },
      output: "Updated.",
    },
    {
      id: "c3",
      name: "Bash",
      input: { command: "npx vitest run src/charts" },
      output: "✓ 14 passed",
    },
  ],
  -12,
)

const CHART_BEFORE = `import { format } from "date-fns"

export function RevenueChart({ points }: Props) {
  const data = points.map((point) => ({
    day: format(new Date(point.day), "MMM d"),
    total: point.total,
  }))
  return <AreaChart data={data} />
}
`

const CHART_AFTER = `import { format, parseISO } from "date-fns"

export function RevenueChart({ points }: Props) {
  const data = points.map((point) => ({
    day: format(parseISO(point.day), "MMM d"),
    total: point.total,
  }))
  return <AreaChart data={data} />
}
`

export const draftPersistence: Scenario = {
  path: "/projects/p-acme/sessions/s-chart",
  storage: {
    "humanity.shelf": JSON.stringify({ open: true, tool: "git" }),
    "humanity.git-view": "changes",
  },
  handlers: baseHandlers({
    projects,
    sessions: [draftThread, ...backgroundThreads],
    publication: { branch: "humanity/2c81-chart-timezone", upstream: null, uncommitted: 3 },
    diffs: {
      "s-chart": [
        fileDiff("src/charts/RevenueChart.tsx", CHART_BEFORE, CHART_AFTER),
        fileDiff(
          "src/charts/RevenueChart.test.tsx",
          'it("labels days", () => {\n  expect(label("2026-03-29")).toBe("Mar 29")\n})\n',
          'it("labels days", () => {\n  expect(label("2026-03-29")).toBe("Mar 29")\n})\n\nit("keeps the day across a DST change", () => {\n  vi.stubEnv("TZ", "America/New_York")\n  expect(label("2026-03-08")).toBe("Mar 8")\n})\n',
        ),
        fileDiff("scratch/notes.md", "", "- check Sydney too\n"),
      ],
    },
    views: {
      "s-chart": [
        snapshot({
          session: draftThread,
          messages: [
            userText(
              "s-chart",
              "The revenue chart shows Mar 7 twice for users in New York. Find out why and fix it.",
              -13,
            ),
            ...draftWork.messages,
            assistantText(
              "s-chart",
              '`new Date("2026-03-08")` parses as UTC midnight, which is still Mar 7 in New York. I switched to `parseISO`, which reads the date in local time, and added a test pinned to `America/New_York`. All 14 chart tests pass.',
              -11,
            ),
            turnResult("s-chart", -11),
          ],
          toolCalls: draftWork.toolCalls,
          contextUsed: 48_000,
        }),
      ],
    },
  }),
  before: () => {
    writeComposerDraft("s-chart", {
      text: "Looks right. Before I commit: does the tooltip use the same label helper? Check it for Sydney (UTC+11) too, and",
      chosen: [],
      attachments: [],
      blocks: [],
    })
    writeCommitDraft("s-chart", {
      message: "fix(charts): read revenue days in local time",
      excludedPaths: ["scratch/notes.md"],
    })
    writeComposerDraft("s-auth", {
      text: "Also keep the old cookie name working for",
      chosen: [],
      attachments: [],
      blocks: [],
    })
  },
  after: () => setPageErrorCount("s-chart", 3),
}
