import {
  assistantText,
  at,
  confirmationApproval,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  userText,
} from "../fixtures.ts"
import { baseHandlers } from "./base.ts"
import { ACME, acme, backgroundThreads, billing } from "./world.ts"

const thread = session({
  id: "s-forge",
  projectId: ACME,
  title: "Fix the 7 day range",
  branch: "fix/seven-day-range",
  autonomy: "ask",
  status: "waiting_for_human",
  updatedAt: at(-1),
})

const PULL = '#42 "Fix the 7 day range" · open · fix/seven-day-range → main · by ana'

const turn = toolTurn(
  "s-forge",
  [
    {
      id: "f1",
      name: "mcp__humanity__issue_read",
      input: { number: 31 },
      output: "Issue #31: The 7 day report starts a day early",
    },
    {
      id: "f2",
      name: "mcp__humanity__preview_act",
      input: { action: "click", selector: "#range-7d" },
      output: "Click #range-7d: done.",
    },
    {
      id: "f3",
      name: "mcp__humanity__preview_act",
      input: { action: "type", selector: "#from", text: "2026-12-24" },
      output: 'Type "2026-12-24" in #from: done.',
    },
    {
      id: "f4",
      name: "mcp__humanity__preview_wait_for",
      input: { text: "7 days" },
      output: 'the text "7 days" is there.',
    },
    {
      id: "f5",
      name: "mcp__humanity__preview_resize",
      input: { device: "iphone-se" },
      output: "The page is 375×667.",
    },
    {
      id: "f6",
      name: "mcp__humanity__pr_create",
      input: { title: "Fix the 7 day range" },
      output: `Opened ${PULL}\nhttps://github.com/acme/app/pull/42`,
    },
    {
      id: "f7",
      name: "mcp__humanity__pr_watch",
      input: {},
      output: PULL,
    },
    {
      id: "f8",
      name: "mcp__humanity__pr_list",
      input: {},
      output: `${PULL}\n#40 "Bump deps" · open · chore/deps → main · by bo`,
    },
    {
      id: "f9",
      name: "mcp__humanity__issue_comment",
      input: { number: 31, body: "Fixed in #42." },
      output: 'Commented on #31 "The 7 day report starts a day early" · open · by bo',
    },
  ],
  -4,
)

const asking = (toolName: string, input: unknown): Scenario => ({
  path: "/projects/p-acme/sessions/s-forge",
  storage: { "humanity.preferences": JSON.stringify({ expandToolCalls: true }) },
  handlers: baseHandlers({
    projects: [acme, billing],
    sessions: [thread, ...backgroundThreads],
    views: {
      "s-forge": [
        snapshot({
          session: thread,
          messages: [
            userText(
              "s-forge",
              "Fix issue 31, open a pull request and merge it once CI passes.",
              -6,
            ),
            ...turn.messages,
            assistantText("s-forge", "CI passed on the pull request.", -2),
          ],
          toolCalls: turn.toolCalls,
          approvals: [
            confirmationApproval({
              id: "c-forge",
              sessionId: "s-forge",
              toolUseId: "f10",
              toolName,
              input,
            }),
          ],
          contextUsed: 48_000,
        }),
      ],
    },
  }),
})

export const forgeScenarios = {
  agentOpensPullRequest: asking("PullRequestCreate", {
    title: "Fix the 7 day range",
    body: "The range started a day early.\n\n- It now covers today and the 6 days before\n- `range.test.ts` covers the end of the day\n\nCloses #31",
    base: "main",
    head: "fix/seven-day-range",
    draft: false,
  }),
  agentMergesPullRequest: asking("PullRequestMerge", {
    number: 42,
    title: "Fix the 7 day range",
    head: "fix/seven-day-range",
    base: "main",
    method: "squash",
  }),
  agentReviewsPullRequest: asking("PullRequestReview", {
    number: 40,
    title: "Bump deps",
    verdict: "request_changes",
    body: "One of these is a major version.",
    comments: [{ path: "package.json", line: 31, body: "`vite` 9 drops Node 20. Stay on 8." }],
  }),
  agentUsesPage: asking("PreviewAct", {
    action: "click",
    selector: "#save-range",
    description: "Click #save-range",
  }),
} satisfies Record<string, Scenario>
