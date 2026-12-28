import { type Approval, type Session, type SessionEvent, threadHref } from "@humanity/contracts"
import {
  assistantText,
  at,
  confirmationApproval,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  turnResult,
  userText,
} from "../fixtures.ts"
import { pushedStream, stream, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { terminalHandlers, terminals } from "./crossPanel.ts"
import { common, range } from "./review.ts"
import { ACME, BILLING } from "./world.ts"

const invoices = session({
  id: "s-invoices",
  projectId: BILLING,
  title: "Add CSV export to invoices page",
  branch: "humanity/77de-invoice-csv",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-billing/s-invoices",
  provider: "codex",
  model: "gpt-5.5-codex",
  status: "idle",
  updatedAt: at(-6),
})

const flaky = session({
  id: "s-flaky",
  projectId: ACME,
  title: "Fix flaky date picker test",
  branch: "humanity/e81a-flaky-picker",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-flaky",
  status: "running",
  updatedAt: at(-1),
})

const waiting = (session: Session): Session => ({ ...session, status: "waiting_for_human" })

const asksToRun = (id: string, thread: Session, command: string): Approval =>
  confirmationApproval({
    id,
    sessionId: thread.id,
    toolUseId: `tu-${id}`,
    toolName: "Bash",
    input: { command },
  })

const question = confirmationApproval({
  id: "cf-flaky-question",
  sessionId: flaky.id,
  toolUseId: "tu-flaky-question",
  toolName: "AskUserQuestion",
  input: {
    questions: [
      {
        header: "Clock",
        question: "Should the test use a fixed clock, or wait for the real one?",
        options: [
          { label: "A fixed clock", description: "The month never changes under the test" },
          { label: "The real one", description: "Closer to what people see" },
        ],
      },
    ],
  },
})

const invoicesView = (): SessionEvent => {
  const turn = toolTurn(
    invoices.id,
    [
      {
        id: "tu-inv-read",
        name: "Read",
        input: { file_path: "src/invoices/InvoicesPage.tsx" },
        output: "export function InvoicesPage() {}",
      },
      {
        id: "tu-inv-test",
        name: "Bash",
        input: { command: "npm test -- invoices", description: "Run the invoice tests" },
        output: "Tests  14 passed (14)",
      },
    ],
    -12,
  )
  return snapshot({
    session: invoices,
    messages: [
      userText(
        invoices.id,
        "Add a CSV export to the invoices page. Keep the current filters in the file.",
        -14,
      ),
      ...turn.messages,
      assistantText(
        invoices.id,
        `The invoices page has an **Export CSV** button. The file holds the rows the filters show, in the same order, with amounts as plain numbers.\n\nDates are written as in [the reports page](${threadHref(ACME, range.id)}).`,
        -7,
      ),
      turnResult(invoices.id, -6),
    ],
    toolCalls: turn.toolCalls,
    contextUsed: 41_000,
  })
}

const flakyView = (): SessionEvent => {
  const turn = toolTurn(
    flaky.id,
    [
      {
        id: "tu-flaky-read",
        name: "Read",
        input: { file_path: "src/components/DatePicker.test.tsx" },
        output: "it('opens on the current month', () => {})",
      },
      {
        id: "tu-flaky-run",
        name: "Bash",
        input: { command: "npm test -- DatePicker --repeat 20" },
        status: "running",
      },
    ],
    -2,
  )
  return snapshot({
    session: flaky,
    messages: [
      userText(flaky.id, "The date picker test fails about one run in ten. Find out why.", -3),
      ...turn.messages,
    ],
    toolCalls: turn.toolCalls,
    contextUsed: 23_000,
  })
}

const handlers = (
  views: Readonly<Record<string, ReadonlyArray<SessionEvent>>> = {},
  sessions: ReadonlyArray<Session> = [range, flaky, invoices],
) =>
  baseHandlers({
    ...common,
    sessions,
    views: {
      ...common.views,
      [invoices.id]: [invoicesView()],
      [flaky.id]: [flakyView()],
      ...views,
    },
  })

export const twoThreads: Scenario = {
  path: `/projects/${ACME}/sessions/${range.id}`,
  handlers: handlers(),
}

const deletable = (sessions: ReadonlyArray<Session>): Scenario["handlers"] => {
  let left = sessions
  const list = pushedStream(() => left)
  return {
    ...handlers({}, sessions),
    "Sessions.watchAll": list.handler,
    "Sessions.delete": ({ sessionId }: { readonly sessionId: string }) => {
      left = left.filter(({ id }) => id !== sessionId)
      list.push(left)
      return value(undefined)
    },
  }
}

export const twoThreadsBeside: Scenario = {
  path: `/projects/${ACME}/sessions/${range.id}?beside=${invoices.id}`,
  handlers: deletable([range, flaky, invoices]),
}

export const twoThreadsBesideTools: Scenario = {
  ...twoThreadsBeside,
  storage: {
    "humanity.shelves": JSON.stringify({
      [range.id]: { open: true, tool: "git" },
      [invoices.id]: { open: true, tool: "notes" },
    }),
  },
}

const askingView = (thread: Session, prompt: string, approval: Approval): SessionEvent =>
  snapshot({
    session: waiting(thread),
    messages: [userText(thread.id, prompt, -3)],
    approvals: [approval],
    contextUsed: 23_000,
  })

const unread = (thread: Session): Session => ({ ...thread, unreadAt: at(-1) })

export const twoThreadsAsking: Scenario = {
  path: `/projects/${ACME}/sessions/${flaky.id}?beside=${invoices.id}`,
  handlers: handlers(
    {
      [flaky.id]: [
        askingView(
          flaky,
          "The date picker test fails about one run in ten. Find out why.",
          asksToRun("cf-flaky", flaky, "npm test -- DatePicker --repeat 20"),
        ),
      ],
      [invoices.id]: [
        askingView(
          invoices,
          "Add a CSV export to the invoices page.",
          asksToRun("cf-invoices", invoices, "npm test -- invoices"),
        ),
      ],
    },
    [range, waiting(flaky), waiting(invoices)].map(unread),
  ),
}

const asksWhileYouWrite = (): Scenario => {
  const events = pushedStream(flakyView)
  return {
    path: `/projects/${ACME}/sessions/${range.id}?beside=${flaky.id}`,
    handlers: {
      ...handlers(),
      "Sessions.subscribe": ({ sessionId }: { readonly sessionId: string }) =>
        sessionId === flaky.id ? events.handler() : stream(...(common.views[range.id] ?? [])),
      "Sessions.sendMessage": () => {
        setTimeout(() => {
          events.push({ _tag: "ApprovalRequested", approval: question })
          events.push({ _tag: "SessionUpdated", session: waiting(flaky) })
        }, 800)
        return value(undefined)
      },
    },
  }
}

export const twoThreadsQuestion: Scenario = asksWhileYouWrite()

export const twoThreadsTerminal: Scenario = {
  path: `/projects/${ACME}/sessions/${range.id}`,
  storage: { "humanity.terminals-open": JSON.stringify({ [invoices.id]: true }) },
  handlers: baseHandlers({
    ...common,
    sessions: [range, flaky, invoices],
    views: { ...common.views, [invoices.id]: [invoicesView()], [flaky.id]: [flakyView()] },
    terminals: { [invoices.id]: terminals },
    extra: { ...common.extra, ...terminalHandlers },
  }),
}
