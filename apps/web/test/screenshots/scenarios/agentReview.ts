import type { AgentComment, SessionEvent } from "@humanity/contracts"
import {
  assistantText,
  at,
  openTools,
  type Scenario,
  snapshot,
  toolTurn,
  turnResult,
  userText,
} from "../fixtures.ts"
import { type MockHandlers, pushedStream, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { common, range } from "./review.ts"

const FILES = (common.diffs[range.id] ?? []).slice(0, 4)

const comment = (
  overrides: Pick<AgentComment, "id" | "path" | "line" | "lineText" | "body"> &
    Partial<AgentComment>,
): AgentComment => ({
  provider: "claude-code",
  scope: "uncommitted",
  side: "new",
  createdAt: at(-3),
  ...overrides,
})

const COMMENTS: ReadonlyArray<AgentComment> = [
  comment({
    id: "c1",
    path: "src/reports/range.ts",
    line: 4,
    lineText: "  const span = Math.min(Math.max(days, MIN_DAYS), MAX_DAYS)",
    body: "`days` can be `NaN` when the link has no number, and `NaN` passes both clamps. The chart then gets an invalid date. Fall back to `MAX_DAYS` first.",
  }),
  comment({
    id: "c2",
    path: "src/auth/requireAuth.ts",
    line: 3,
    lineText: "  if (session === undefined || session.expiresAt < Date.now()) {",
    body: "`expiresAt` is in seconds in the session store, so every session counts as expired:\n\n```ts\nsession.expiresAt * 1000 < Date.now()\n```",
  }),
  comment({
    id: "c3",
    path: "src/server/app.ts",
    line: 3,
    lineText: 'import { reports } from "./routes/reports"',
    body: "Nit: the health check goes through `requireAuth` too now. Mount it before.",
  }),
]

const thread = (comments: ReadonlyArray<AgentComment>): SessionEvent => {
  const { messages, toolCalls } = toolTurn(
    range.id,
    [
      {
        id: "t-diff",
        name: "Bash",
        input: { command: "git diff", description: "Read the uncommitted changes" },
        output: "diff --git a/src/reports/range.ts b/src/reports/range.ts",
      },
      {
        id: "t-comment",
        name: "mcp__humanity__comment_on_changes",
        input: {
          comments: COMMENTS.map(({ path, line, body }) => ({ path, line, body })),
        },
        output: `Left ${COMMENTS.length} comments on the changes. The human sees them in Source control:\n${COMMENTS.map((each) => `[${each.id}] ${each.path}:${each.line}`).join("\n")}`,
      },
    ],
    -4,
  )
  return snapshot({
    session: range,
    messages: [
      userText(
        range.id,
        "Review the uncommitted changes. Leave a comment on each line that needs work, then tell me what you think overall.",
        -5,
      ),
      ...messages,
      assistantText(
        range.id,
        "Close, but not ready: the expiry check compares seconds with milliseconds, so everyone would be signed out. The other two are smaller.",
        -3,
      ),
      turnResult(range.id, -3, 48_000),
    ],
    toolCalls,
    agentComments: comments,
  })
}

const handlers = (): MockHandlers => {
  let comments = COMMENTS
  const events = pushedStream(() => thread(comments))
  return {
    ...baseHandlers({ ...common, diffs: { [range.id]: FILES } }),
    "Sessions.subscribe": events.handler,
    "Sessions.dismissAgentComments": ({ ids }: { readonly ids: ReadonlyArray<string> }) => {
      comments = comments.filter((each) => !ids.includes(each.id))
      events.push({ _tag: "AgentCommentsChanged", comments })
      return value(undefined)
    },
  }
}

const scenario = (maximized: boolean): Scenario => ({
  path: "/projects/p-acme/sessions/s-range",
  storage: openTools(range.id, { tool: "git", ...(maximized ? { maximized } : {}) }),
  handlers: handlers(),
})

export const agentReview = scenario(false)

export const agentReviewWide = scenario(true)
