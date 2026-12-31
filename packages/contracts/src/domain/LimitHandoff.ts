import { Schema } from "effect"
import { HandoffPreview } from "./Handoff.ts"
import { AgentProvider } from "./Provider.ts"
import type { PlanUsage, PlanWindow } from "./Session.ts"

/** A provider and account a thread can move to when its own ran out. */
export const HandoffDestination = Schema.Struct({
  provider: AgentProvider,
  accountId: Schema.String,
  accountName: Schema.String,
  model: Schema.NullOr(Schema.String),
  quotaUsed: Schema.NullOr(Schema.Number),
})
export type HandoffDestination = typeof HandoffDestination.Type

export const LimitHandoff = Schema.Struct({
  destinations: Schema.Array(HandoffDestination),
  destination: Schema.NullOr(HandoffDestination),
  preview: Schema.NullOr(HandoffPreview),
  /** The first draft of the message that goes with it, for the human to edit. */
  message: Schema.String,
  tasks: Schema.Array(Schema.String),
  files: Schema.Array(Schema.String),
  checks: Schema.Array(Schema.String),
  /** Timed messages of this thread that would send the same thing again at the reset. */
  retries: Schema.Array(Schema.String),
})
export type LimitHandoff = typeof LimitHandoff.Type

const QUOTA_WORDS =
  /usage limit|quota (?:exceeded|exhausted|reached)|exceeded your (?:current )?quota|insufficient[_ ]quota|out of (?:extra )?(?:usage|credits)|hit your (?:usage |session |weekly )?limit|(?:session|weekly|hour|monthly|plan) limit reached/i

/** The provider said the plan is used up. A network error or a brief rate limit is not that. */
export const quotaExhausted = (
  error: string | null,
  plan: PlanUsage | null,
  now: Date,
): boolean => {
  if (error === null) return false
  if (QUOTA_WORDS.test(error)) return true
  return [plan?.fiveHour ?? null, plan?.sevenDay ?? null].some(
    (window) =>
      window !== null &&
      window.utilization >= 100 &&
      windowOpen(window, now) &&
      /limit|quota|credits|\b429\b/i.test(error),
  )
}

export const windowOpen = ({ resetsAt }: PlanWindow, now: Date): boolean => {
  if (resetsAt === null) return true
  const resets = Date.parse(resetsAt)
  return Number.isNaN(resets) || resets > now.getTime()
}

export const limitResetsAt = (plan: PlanUsage | null, now: Date): string | null => {
  if (plan === null) return null
  const full = (windows: ReadonlyArray<PlanWindow | null>) =>
    windows.filter(
      (window) => window !== null && window.utilization >= 100 && windowOpen(window, now),
    )
  const blocking = full([plan.fiveHour, plan.sevenDay])
  const waits = (blocking.length > 0 ? blocking : full(plan.models)).map((window) =>
    Date.parse(window?.resetsAt ?? ""),
  )
  return waits.length === 0 || waits.some(Number.isNaN)
    ? null
    : new Date(Math.max(...waits)).toISOString()
}

export const limitHandoffMessage = (work: {
  readonly tasks: ReadonlyArray<string>
  readonly files: ReadonlyArray<string>
  readonly checks: ReadonlyArray<string>
  readonly waiting: ReadonlyArray<string>
}): string => {
  const list = (title: string, items: ReadonlyArray<string>, most: number) =>
    items.length === 0
      ? []
      : [
          title,
          ...items.slice(0, most).map((item) => `- ${item}`),
          ...(items.length > most ? [`- and ${items.length - most} more`] : []),
          "",
        ]
  return [
    "The agent before you ran out of its plan's quota. Continue its work from here.",
    "",
    ...list("Not finished yet:", work.tasks, 20),
    ...list("Changed files to look at first:", work.files, 30),
    ...list("Checks to run again:", work.checks, 10),
    ...work.waiting.flatMap((text) => [text, ""]),
  ]
    .join("\n")
    .trimEnd()
}
