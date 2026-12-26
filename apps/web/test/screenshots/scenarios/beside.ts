import type { SessionEvent } from "@humanity/contracts"
import {
  assistantText,
  at,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  turnResult,
  userText,
} from "../fixtures.ts"
import { baseHandlers } from "./base.ts"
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
        "The invoices page has an **Export CSV** button. The file holds the rows the filters show, in the same order, with amounts as plain numbers.",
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

const handlers = () =>
  baseHandlers({
    ...common,
    sessions: [range, flaky, invoices],
    views: { ...common.views, [invoices.id]: [invoicesView()], [flaky.id]: [flakyView()] },
  })

export const twoThreads: Scenario = {
  path: `/projects/${ACME}/sessions/${range.id}`,
  handlers: handlers(),
}
