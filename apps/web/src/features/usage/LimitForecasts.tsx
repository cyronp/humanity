import { useAtomValue } from "@effect/atom-react"
import type { UsageForecast } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { useEffect } from "react"
import { registry } from "@/lib/registry"
import { HumanityClient, keys } from "@/lib/rpc"
import { forecastBasis, forecastHeadline } from "./forecast.ts"

const forecastsAtom = HumanityClient.query("Activity.forecasts", undefined, {
  reactivityKeys: [keys.forecasts],
})

const NONE: ReadonlyArray<UsageForecast> = []

/** The estimates, read again whenever the limits were. */
export const useForecasts = (readAt: number): ReadonlyArray<UsageForecast> => {
  const result = useAtomValue(forecastsAtom)
  useEffect(() => registry.refresh(forecastsAtom), [readAt])
  return AsyncResult.isSuccess(result) ? result.value : NONE
}

export function LimitForecast({
  forecast,
  now,
}: {
  readonly forecast: UsageForecast | undefined
  readonly now: number
}) {
  if (forecast === undefined) return null
  return (
    <p className="text-xs text-pretty text-muted-foreground">
      <span
        className={
          forecast.state === "reached" || forecast.state === "before_reset" ? "text-warning" : ""
        }
      >
        {forecastHeadline(forecast, now)}
      </span>{" "}
      {forecastBasis(forecast, now)}
    </p>
  )
}
