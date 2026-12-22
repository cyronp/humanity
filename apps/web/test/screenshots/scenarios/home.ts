import type { Branch } from "@humanity/contracts"
import { at, type Scenario } from "../fixtures.ts"
import { value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { common } from "./missionControl.ts"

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

export const homeWithoutProjects: Scenario = {
  path: "/",
  handlers: baseHandlers({ projects: [], sessions: [], views: {} }),
}
