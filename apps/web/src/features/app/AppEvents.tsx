import { useAtomSet, useAtomValue } from "@effect/atom-react"
import type { AppEvent, AppPart } from "@humanity/contracts"
import { Effect, Schedule, Stream } from "effect"
import { AsyncResult, Atom, Reactivity } from "effect/reactivity"
import { useEffect } from "react"
import { HumanityClient, keys } from "@/lib/rpc"
import { changeTheme } from "@/lib/theme"

const KEPT = 50

const appEventsAtom = HumanityClient.runtime
  .atom(() =>
    Stream.unwrap(
      HumanityClient.use((client) => Effect.succeed(client("App.events", undefined))),
    ).pipe(
      Stream.retry(Schedule.spaced("1 second")),
      Stream.scan(
        (): { readonly count: number; readonly recent: ReadonlyArray<AppEvent> } => ({
          count: 0,
          recent: [],
        }),
        ({ count, recent }, event) => ({
          count: count + 1,
          recent: [...recent, event].slice(-KEPT),
        }),
      ),
    ),
  )
  .pipe(Atom.keepAlive)

const refreshPartAtom = HumanityClient.runtime.fn((part: AppPart) =>
  Reactivity.invalidate([keys[part]]),
)

const seen = { count: 0 }

export function AppEvents() {
  const result = useAtomValue(appEventsAtom)
  const refresh = useAtomSet(refreshPartAtom)
  useEffect(() => {
    if (!AsyncResult.isSuccess(result)) return
    const { count, recent } = result.value
    const fresh = count - seen.count
    seen.count = count
    for (const event of fresh === 0 ? [] : recent.slice(-fresh)) {
      if (event._tag === "ThemeSet") changeTheme(event.change)
      else refresh(event.part)
    }
  }, [result, refresh])
  return null
}
