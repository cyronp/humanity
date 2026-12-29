import { formatSpan, type UsageForecast } from "@humanity/contracts"

const at = (iso: string | null, now: number): string | undefined => {
  if (iso === null) return undefined
  const time = new Date(iso)
  const near = Math.abs(time.getTime() - now) < 20 * 3_600_000
  return time.toLocaleString([], {
    ...(near ? {} : { weekday: "short", day: "numeric", month: "short" }),
    hour: "2-digit",
    minute: "2-digit",
  })
}

/** What to expect of a limit, always with the range it may fall in. */
export const forecastHeadline = (forecast: UsageForecast, now: number): string => {
  const from = at(forecast.earliestAt, now)
  const to = at(forecast.latestAt, now)
  const range =
    from === undefined ? "" : to === undefined ? `after ${from}` : `between ${from} and ${to}`
  switch (forecast.state) {
    case "reached":
      return "The limit is reached."
    case "before_reset":
      return `Likely reached ${range}, before it resets.`
    case "maybe":
      return `May be reached before it resets, not before ${from ?? "then"}.`
    case "after_reset":
      return "At this pace it resets before you reach it."
    case "steady":
      return "It has not gone up lately."
    case "unknown":
      return "No estimate."
  }
}

/** What the estimate rests on. */
export const forecastBasis = (forecast: UsageForecast, now: number): string =>
  [
    forecast.note ?? undefined,
    `From ${forecast.samples} ${forecast.samples === 1 ? "reading" : "readings"} over ${formatSpan(
      Math.max(0, Date.parse(forecast.updatedAt) - Date.parse(forecast.observedFrom)),
    )}, the last ${formatSpan(Math.max(0, now - Date.parse(forecast.updatedAt)))} ago.`,
  ]
    .filter((part) => part !== undefined)
    .join(" ")
