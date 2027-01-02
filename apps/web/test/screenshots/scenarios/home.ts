import { openSettings } from "@/features/settings/settings"
import type { Branch, Session } from "@humanity/contracts"
import { at, type Scenario, session } from "../fixtures.ts"
import { value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { common } from "./missionControl.ts"
import { everyProvider } from "./models.ts"
import { ACME, BILLING } from "./world.ts"

const branch = (name: string, isCurrent: boolean): Branch => ({
  name,
  isCurrent,
  isRemote: false,
  upstream: null,
  commit: "9f1c2e7",
  subject: "feat: pick a report range",
  author: "Dana",
  committedAt: at(-90),
  ahead: 0,
  behind: 0,
})

const branches = {
  "Git.branches": () => value([branch("main", true), branch("docs/webhook-retries", false)]),
}

export const homeWithThreads: Scenario = {
  path: "/",
  handlers: baseHandlers({ ...common, extra: { ...common.extra, ...branches } }),
}

export const homeWithEveryProvider: Scenario = {
  path: "/",
  handlers: baseHandlers({ ...common, extra: { ...common.extra, ...branches, ...everyProvider } }),
}

/** The agents the human added, in Settings. */
export const settingsOtherAgents: Scenario = {
  ...homeWithEveryProvider,
  after: () => openSettings("providers", "acp"),
}

/** An agent's own setup: its variables, options and models. */
export const settingsAgentSetup: Scenario = {
  ...homeWithEveryProvider,
  after: () => openSettings("providers", "claude-code"),
}

export const homeAllQuiet: Scenario = {
  path: "/",
  handlers: baseHandlers({
    ...common,
    sessions: common.sessions
      .filter((session) => session.status === "idle")
      .map((session) => ({ ...session, unreadAt: null })),
    pending: [],
    extra: { ...common.extra, ...branches },
  }),
}

const thread = (id: string, title: string, status: Session["status"], minute: number) =>
  session({
    id,
    projectId: minute % 2 === 0 ? ACME : BILLING,
    title,
    branch: `humanity/${id}`,
    inWorktree: true,
    status,
    updatedAt: at(minute),
    unreadAt: id === "unread" ? at(minute) : null,
  })

export const threadStatuses: Scenario = {
  path: "/",
  storage: {
    "humanity.threadFilter": JSON.stringify({
      projectIds: [],
      providers: [],
      statuses: ["waiting_for_human", "running", "idle", "interrupted", "error", "ended"],
      order: "newest",
      groupBy: "attention",
    }),
  },
  handlers: baseHandlers({
    ...common,
    sessions: [
      thread("asks", "Rotate the webhook signing key", "waiting_for_human", -1),
      thread("works", "Refactor auth middleware to use sessions", "running", -2),
      thread("unread", "Add CSV export to invoices page", "idle", -6),
      thread("read", "Document the webhook retry policy", "idle", -9),
      thread("stopped", "Try the new date picker", "interrupted", -14),
      thread("failed", "Fix flaky date picker test", "error", -18),
      thread("ended", "Bump the lint rules", "ended", -55),
    ],
    pending: [],
    extra: { ...common.extra, ...branches },
  }),
}

export const homeWithoutProjects: Scenario = {
  path: "/",
  handlers: baseHandlers({ projects: [], sessions: [], views: {} }),
}
