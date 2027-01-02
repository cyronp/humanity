import type {
  MergeWhenReady,
  PullRequestCheck,
  PullRequestFeed,
  ThreadTelemetry,
} from "@humanity/contracts"
import { openSettings } from "@/features/settings/settings"
import { at, openTools, type Scenario } from "../fixtures.ts"
import { baseHandlers } from "./base.ts"
import { installFakeDesktop } from "../fakeDesktop.ts"
import { common, PULL_REQUEST, range } from "./review.ts"

export const settingsChat: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  handlers: baseHandlers(common),
  after: () => openSettings("chat"),
}

/** The settings only the desktop app has, under General. */
export const settingsThisComputer: Scenario = {
  path: "/projects/p-acme/sessions/s-range",
  handlers: baseHandlers(common),
  before: () => installFakeDesktop({}),
  after: () => openSettings("general"),
}

const check = (name: string, status: PullRequestCheck["status"]): PullRequestCheck => ({
  name,
  status,
  description: null,
  url: `https://github.com/acme/acme-dashboard/actions/runs/${name}`,
  startedAt: at(-6),
  finishedAt: status === "success" || status === "failure" ? at(-2) : null,
})

const RUNNING = [
  check("lint", "success"),
  check("typecheck", "success"),
  check("test (web)", "running"),
  check("build", "queued"),
]

const FAILED = [
  check("lint", "success"),
  check("typecheck", "success"),
  check("test (web)", "failure"),
]

const telemetryOf = (
  ci: "pending" | "failing" | "passing",
  mergesWhenReady: boolean,
): ThreadTelemetry => ({
  sessionId: range.id,
  pending: 0,
  activity: null,
  backgroundAgents: 0,
  progress: null,
  stuck: null,
  stopped: null,
  diff: null,
  toReview: null,
  pullRequest: { number: PULL_REQUEST.number, state: "open", ci, own: true, mergesWhenReady },
})

const merging = (
  checks: ReadonlyArray<PullRequestCheck>,
  ci: "pending" | "failing" | "passing",
  mergeWhenReady: MergeWhenReady | null,
): Scenario => ({
  path: "/projects/p-acme/sessions/s-range",
  storage: openTools("s-range", { tool: "git" }, "pull-request"),
  handlers: baseHandlers({
    ...common,
    diffs: {},
    telemetry: [telemetryOf(ci, mergeWhenReady !== null)],
    feed: {
      pullRequest: PULL_REQUEST as NonNullable<PullRequestFeed["pullRequest"]>,
      checks,
      mergeWhenReady,
    },
  }),
})

export const mergeWhileChecksRun = merging(RUNNING, "pending", null)
export const mergeAllPassed = merging(
  FAILED.map((each) => ({ ...each, status: "success" as const })),
  "passing",
  null,
)
export const mergeHeld = merging(RUNNING, "pending", {
  method: "squash",
  waitingFor: "2 checks to finish",
})
export const mergeHeldByFailure = merging(FAILED, "failing", {
  method: "rebase",
  waitingFor: "1 failing check to pass",
})

const watchedTelemetry = telemetryOf("pending", false)

export const watchedUntilGreen: Scenario = {
  ...merging(RUNNING, "pending", null),
  handlers: baseHandlers({
    ...common,
    diffs: {},
    telemetry: [
      {
        ...watchedTelemetry,
        pullRequest: { ...watchedTelemetry.pullRequest!, forge: "github", watchedUntil: "passed" },
      },
    ],
    feed: {
      pullRequest: PULL_REQUEST as NonNullable<PullRequestFeed["pullRequest"]>,
      checks: RUNNING,
      mergeWhenReady: null,
    },
  }),
}
