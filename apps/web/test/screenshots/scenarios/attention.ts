import type { ThreadTelemetry } from "@humanity/contracts"
import { at, type Scenario, session } from "../fixtures.ts"
import { baseHandlers } from "./base.ts"
import { common } from "./missionControl.ts"
import { ACME, BILLING } from "./world.ts"

const thread = (
  id: string,
  title: string,
  branch: string,
  minutes: number,
  extra: Partial<Parameters<typeof session>[0]> = {},
) =>
  session({
    id,
    projectId: ACME,
    title,
    branch,
    inWorktree: true,
    worktreePath: `C:/Users/dev/.humanity/worktrees/p-acme/${id}`,
    status: "idle",
    updatedAt: at(-minutes),
    ...extra,
  })

const facts = (
  sessionId: ThreadTelemetry["sessionId"],
  extra: Partial<ThreadTelemetry>,
): ThreadTelemetry => ({
  sessionId,
  pending: 0,
  activity: null,
  backgroundAgents: 0,
  diff: null,
  toReview: null,
  pullRequest: null,
  ...extra,
})

const red = thread("s-red", "Cache the reports query", "humanity/9f20-cache-reports", 34)
const files = thread("s-files", "Export reports as CSV", "humanity/19fd-export-csv", 6, {
  unreadAt: at(-6),
})
const open = thread("s-open", "Tidy the settings page", "humanity/0ab3-tidy-settings", 21)
const commits = thread("s-commits", "Rename the billing module", "humanity/7c1e-billing", 48, {
  projectId: BILLING,
})
const agents = thread("s-agents", "Audit every use of the old API", "humanity/5d44-audit", 3)

const telemetry: ReadonlyArray<ThreadTelemetry> = [
  ...common.telemetry,
  facts(red.id, {
    pullRequest: { number: 231, state: "open", ci: "failing", own: true, mergesWhenReady: false },
  }),
  facts(files.id, { toReview: { files: 3, additions: 120, deletions: 14, commits: 0 } }),
  facts(open.id, {
    toReview: { files: 0, additions: 0, deletions: 0, commits: 2 },
    pullRequest: { number: 228, state: "open", ci: "passing", own: true, mergesWhenReady: false },
  }),
  facts(commits.id, { toReview: { files: 0, additions: 0, deletions: 0, commits: 2 } }),
  facts(agents.id, { backgroundAgents: 2 }),
]

const scenario = (extra: Partial<Scenario> = {}): Scenario => ({
  path: "/",
  handlers: baseHandlers({
    ...common,
    sessions: [red, files, open, commits, agents, ...common.sessions],
    telemetry,
  }),
  ...extra,
})

export const attention: Readonly<Record<string, Scenario>> = {
  "attention-sections": scenario(),
  "attention-minimal": scenario({
    storage: { "humanity.preferences": JSON.stringify({ threadRows: "minimal" }) },
  }),
  "attention-needs-you": scenario({
    storage: { "humanity.sidebar.place": JSON.stringify({ kind: "needs-you" }) },
  }),
}
