import type { Session } from "@humanity/contracts"
import { at, project, session } from "../fixtures.ts"

export const ACME = "p-acme"
export const BILLING = "p-billing"

export const acme = project({ id: ACME, name: "acme-dashboard" })
export const billing = project({
  id: BILLING,
  name: "billing-service",
  localPath: "C:/Users/dev/code/billing-service",
  githubFullName: "acme/billing-service",
})

export const projects = [acme, billing]

export const backgroundThreads: ReadonlyArray<Session> = [
  session({
    id: "s-auth",
    projectId: ACME,
    title: "Refactor auth middleware to use sessions",
    branch: "humanity/a41c-refactor-auth",
    inWorktree: true,
    worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-auth",
    status: "running",
    updatedAt: at(-1),
  }),
  session({
    id: "s-invoices",
    projectId: BILLING,
    title: "Add CSV export to invoices page",
    branch: "humanity/77de-invoice-csv",
    inWorktree: true,
    worktreePath: "C:/Users/dev/.humanity/worktrees/p-billing/s-invoices",
    provider: "codex",
    model: "gpt-5.5-codex",
    status: "idle",
    unreadAt: at(-6),
    updatedAt: at(-6),
  }),
  session({
    id: "s-flaky",
    projectId: ACME,
    title: "Fix flaky date picker test",
    branch: "main",
    status: "error",
    updatedAt: at(-18),
  }),
  session({
    id: "s-docs",
    projectId: BILLING,
    title: "Document the webhook retry policy",
    branch: "docs/webhook-retries",
    status: "idle",
    updatedAt: at(-55),
  }),
]
