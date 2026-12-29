import { Schema } from "effect"
import { groupBy } from "../groupBy.ts"
import { AgentProvider } from "./Provider.ts"
import { PlanWindowName } from "./Usage.ts"

export const LimitSample = Schema.Struct({
  provider: AgentProvider,
  accountKey: Schema.String,
  window: PlanWindowName,
  utilization: Schema.Number,
  resetsAt: Schema.NullOr(Schema.String),
  sampledAt: Schema.String,
})
export type LimitSample = typeof LimitSample.Type

export const ForecastState = Schema.Literals([
  "reached",
  "before_reset",
  "maybe",
  "after_reset",
  "steady",
  "unknown",
])
export type ForecastState = typeof ForecastState.Type

export const UsageForecast = Schema.Struct({
  provider: AgentProvider,
  accountKey: Schema.String,
  window: PlanWindowName,
  state: ForecastState,
  utilization: Schema.Number,
  resetsAt: Schema.NullOr(Schema.String),
  /** When the limit is reached at the average pace, and at the fastest and slowest one seen. */
  expectedAt: Schema.NullOr(Schema.String),
  earliestAt: Schema.NullOr(Schema.String),
  latestAt: Schema.NullOr(Schema.String),
  observedFrom: Schema.String,
  updatedAt: Schema.String,
  samples: Schema.Int,
  note: Schema.NullOr(Schema.String),
})
export type UsageForecast = typeof UsageForecast.Type

const HOUR = 3_600_000
const LOOKBACK_MS: Readonly<Record<PlanWindowName, number>> = {
  five_hour: 5 * HOUR,
  seven_day: 7 * 24 * HOUR,
}
const STALE_MS: Readonly<Record<PlanWindowName, number>> = {
  five_hour: HOUR,
  seven_day: 24 * HOUR,
}
const LEAST_SPAN_MS: Readonly<Record<PlanWindowName, number>> = {
  five_hour: 10 * 60_000,
  seven_day: 3 * HOUR,
}
const LEAST_SAMPLES = 3
const RESET_SLACK_MS = 10 * 60_000

const timeOf = (iso: string) => Date.parse(iso)

/** The samples since the window last started over: a drop, or another reset time. */
const sinceReset = (samples: ReadonlyArray<LimitSample>): ReadonlyArray<LimitSample> => {
  let start = 0
  for (let index = 1; index < samples.length; index++) {
    const before = samples[index - 1]!
    const after = samples[index]!
    const moved =
      before.resetsAt !== null &&
      after.resetsAt !== null &&
      Math.abs(timeOf(after.resetsAt) - timeOf(before.resetsAt)) > RESET_SLACK_MS
    const passed = before.resetsAt !== null && timeOf(before.resetsAt) <= timeOf(after.sampledAt)
    if (moved || passed || after.utilization < before.utilization - 1) start = index
  }
  return samples.slice(start)
}

const forecastWindow = (all: ReadonlyArray<LimitSample>, now: number): UsageForecast => {
  const sorted = all
    .filter((sample) => timeOf(sample.sampledAt) <= now)
    .toSorted((a, b) => timeOf(a.sampledAt) - timeOf(b.sampledAt))
  const latest = sorted.at(-1) ?? all[0]!
  const since = now - LOOKBACK_MS[latest.window]
  const used = sinceReset(sorted).filter((sample) => timeOf(sample.sampledAt) >= since)
  const first = used[0] ?? latest
  const base = {
    provider: latest.provider,
    accountKey: latest.accountKey,
    window: latest.window,
    utilization: latest.utilization,
    resetsAt: latest.resetsAt,
    expectedAt: null,
    earliestAt: null,
    latestAt: null,
    observedFrom: first.sampledAt,
    updatedAt: latest.sampledAt,
    samples: used.length,
    note: null,
  }
  const unknown = (note: string): UsageForecast => ({ ...base, state: "unknown", note })
  const resets = latest.resetsAt === null ? null : timeOf(latest.resetsAt)
  if (resets !== null && resets <= now) {
    return unknown("The window started over. A new estimate needs new readings.")
  }
  if (latest.utilization >= 100) return { ...base, state: "reached" }
  if (now - timeOf(latest.sampledAt) > STALE_MS[latest.window]) {
    return unknown("The last reading is too old.")
  }
  const span = timeOf(latest.sampledAt) - timeOf(first.sampledAt)
  if (used.length < LEAST_SAMPLES || span < LEAST_SPAN_MS[latest.window]) {
    return unknown("There are too few readings since the window started.")
  }
  const pace = (latest.utilization - first.utilization) / span
  if (pace <= 0) return { ...base, state: "steady" }

  // Thirds of the time, not of the readings, so a burst of readings weighs no more than a pause.
  const paces = [0, 1, 2].flatMap((third) => {
    const from = timeOf(first.sampledAt) + (span / 3) * third
    const to = from + span / 3
    const inside = used.filter((sample) => {
      const at = timeOf(sample.sampledAt)
      return at >= from && at <= to
    })
    const a = inside[0]
    const b = inside.at(-1)
    if (a === undefined || b === undefined || a === b) return []
    return [(b.utilization - a.utilization) / (timeOf(b.sampledAt) - timeOf(a.sampledAt))]
  })
  const fastest = Math.max(pace, ...paces)
  const slowest = Math.min(pace, ...paces)
  const left = 100 - latest.utilization
  const at = (speed: number) =>
    speed <= 0 ? null : new Date(timeOf(latest.sampledAt) + left / speed).toISOString()
  const beforeReset = (time: string | null) =>
    time !== null && (resets === null || timeOf(time) < resets)
  const expectedAt = at(pace)
  const earliestAt = at(fastest)
  const latestAt = at(slowest)
  return {
    ...base,
    expectedAt,
    earliestAt,
    latestAt,
    state: beforeReset(latestAt)
      ? "before_reset"
      : beforeReset(expectedAt) || beforeReset(earliestAt)
        ? "maybe"
        : "after_reset",
    note: paces.length < 2 ? "There are gaps in the readings." : null,
  }
}

/** One estimate per provider, account and window, from what the provider itself reported. */
export const forecastUsage = (
  samples: ReadonlyArray<LimitSample>,
  now: Date,
): ReadonlyArray<UsageForecast> =>
  [
    ...groupBy(samples, (each) => `${each.provider}|${each.accountKey}|${each.window}`).values(),
  ].map((own) => forecastWindow(own, now.getTime()))
