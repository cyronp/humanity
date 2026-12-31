import {
  type DesktopUpdateCommand,
  type TrackRelease,
  type UpdatePreferences,
  type UpdateState,
  type UpdateStatus,
  type UpdateTrack,
  type UpdateTracks,
  UpdatesUnavailable,
} from "@humanity/contracts"
import { Context, Effect, Layer, PubSub, Ref, Stream, SubscriptionRef } from "effect"
import { PreferencesService } from "./PreferencesService.ts"

const NO_DESKTOP_REASON =
  "Updates are installed by the desktop app. Open Humanity from it to update."
const NO_DESKTOP: UpdateState = { _tag: "Unsupported", reason: NO_DESKTOP_REASON }
const IDLE: UpdateState = { _tag: "Idle" }
const RELEASES_API = "https://api.github.com/repos/cyronp/humanity/releases"
const RELEASE_FETCH_TIMEOUT_MS = 6_000

const parseSemver = (raw: string): readonly [number, number, number] | undefined => {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(raw.trim())
  if (match === null) return undefined
  return [Number(match[1]), Number(match[2]), Number(match[3])] as const
}

const isNewerSemver = (candidate: string, current: string): boolean => {
  const next = parseSemver(candidate)
  const base = parseSemver(current)
  if (next === undefined || base === undefined) return candidate.trim() !== current.trim()
  for (let i = 0; i < 3; i++) {
    if (next[i]! !== base[i]!) return next[i]! > base[i]!
  }
  return false
}

const fetchTrackRelease = async (
  track: UpdateTrack,
  currentVersion: string | null,
): Promise<TrackRelease | null> => {
  const endpoint = track === "nightly" ? `${RELEASES_API}/tags/nightly` : `${RELEASES_API}/latest`
  try {
    const response = await fetch(endpoint, {
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": "humanity-updater",
      },
      signal: AbortSignal.timeout(RELEASE_FETCH_TIMEOUT_MS),
    })
    if (!response.ok) return null
    const data = (await response.json()) as {
      readonly tag_name?: string
      readonly name?: string
      readonly html_url?: string
      readonly published_at?: string
    }
    const tag = typeof data.tag_name === "string" ? data.tag_name : ""
    const name = typeof data.name === "string" && data.name !== "" ? data.name : tag
    const url = typeof data.html_url === "string" ? data.html_url : ""
    if (tag === "" || url === "") return null
    const version = track === "nightly" ? name : tag.replace(/^v/i, "")
    const publishedAt = typeof data.published_at === "string" ? data.published_at : null
    const hasUpdate =
      currentVersion === null
        ? true
        : track === "nightly"
          ? !currentVersion.includes("nightly") || !name.includes(currentVersion)
          : isNewerSemver(version, currentVersion)
    return { track, version, name, publishedAt, url, hasUpdate }
  } catch {
    return null
  }
}

const fetchAllTracks = (currentVersion: string | null): Effect.Effect<UpdateTracks> =>
  Effect.tryPromise(async () => {
    const [stable, nightly] = await Promise.all([
      fetchTrackRelease("stable", currentVersion),
      fetchTrackRelease("nightly", currentVersion),
    ])
    return { stable, nightly } satisfies UpdateTracks
  }).pipe(Effect.orElseSucceed((): UpdateTracks => ({ stable: null, nightly: null })))

export class UpdateService extends Context.Service<
  UpdateService,
  {
    readonly watch: Stream.Stream<UpdateStatus>
    readonly setPreferences: (preferences: UpdatePreferences) => Effect.Effect<UpdatePreferences>
    readonly check: Effect.Effect<void, UpdatesUnavailable>
    readonly install: Effect.Effect<void, UpdatesUnavailable>
    readonly installTrack: (track: UpdateTrack) => Effect.Effect<void, UpdatesUnavailable>
    readonly attachDesktop: (version: string) => Stream.Stream<DesktopUpdateCommand>
    readonly report: (state: UpdateState) => Effect.Effect<void>
  }
>()("humanity/UpdateService") {
  static readonly layer = Layer.effect(
    UpdateService,
    Effect.gen(function* () {
      const preferences = yield* PreferencesService
      const initialPrefs = yield* preferences.updates
      const status = yield* SubscriptionRef.make<UpdateStatus>({
        currentVersion: null,
        preferences: initialPrefs,
        state: NO_DESKTOP,
      })
      const commands = yield* PubSub.unbounded<DesktopUpdateCommand>()
      const attached = yield* Ref.make(0)

      const refreshTracks = Effect.gen(function* () {
        const current = yield* SubscriptionRef.get(status)
        const tracks = yield* fetchAllTracks(current.currentVersion)
        yield* SubscriptionRef.update(status, (latest) => ({ ...latest, tracks }))
      })

      if (initialPrefs.autoCheck && process.env["VITEST"] === undefined) {
        yield* Effect.forkScoped(refreshTracks)
      }

      const send = (command: DesktopUpdateCommand) =>
        Effect.gen(function* () {
          if ((yield* Ref.get(attached)) === 0) {
            return yield* new UpdatesUnavailable({ reason: NO_DESKTOP_REASON })
          }
          yield* PubSub.publish(commands, command)
        })

      const setPreferences = Effect.fn("UpdateService.setPreferences")(function* (
        next: UpdatePreferences,
      ) {
        const saved = yield* preferences.setUpdates(next)
        yield* SubscriptionRef.update(status, (current) => ({ ...current, preferences: saved }))
        yield* PubSub.publish(commands, { _tag: "Configure", preferences: saved })
        return saved
      })

      const check = Effect.gen(function* () {
        if (process.env["VITEST"] === undefined) {
          yield* Effect.forkDetach(refreshTracks)
        }
        yield* send({ _tag: "Check" })
      })

      const installTrack = (track: UpdateTrack) =>
        Effect.gen(function* () {
          const current = yield* SubscriptionRef.get(status)
          if (current.preferences.track !== track) {
            yield* setPreferences({ ...current.preferences, track })
          }
          yield* send({ _tag: "Install", track })
        })

      const attachDesktop = (version: string): Stream.Stream<DesktopUpdateCommand> =>
        Stream.unwrap(
          Effect.gen(function* () {
            const subscription = yield* PubSub.subscribe(commands)
            yield* Ref.update(attached, (count) => count + 1)
            yield* Effect.addFinalizer(() =>
              Ref.updateAndGet(attached, (count) => count - 1).pipe(
                Effect.flatMap((left) =>
                  left === 0
                    ? SubscriptionRef.update(status, (current) => ({
                        ...current,
                        currentVersion: null,
                        state: NO_DESKTOP,
                      }))
                    : Effect.void,
                ),
              ),
            )
            const current = yield* SubscriptionRef.updateAndGet(status, (previous) => ({
              ...previous,
              currentVersion: version,
              state: IDLE,
            }))
            if (current.preferences.autoCheck && process.env["VITEST"] === undefined) {
              yield* Effect.forkDetach(refreshTracks)
            }
            return Stream.concat(
              Stream.succeed<DesktopUpdateCommand>({
                _tag: "Configure",
                preferences: current.preferences,
              }),
              Stream.fromSubscription(subscription),
            )
          }),
        )

      const report = (state: UpdateState) =>
        SubscriptionRef.update(status, (current) =>
          current.currentVersion === null ? current : { ...current, state },
        )

      return UpdateService.of({
        watch: SubscriptionRef.changes(status),
        setPreferences,
        check,
        install: send({ _tag: "Install" }),
        installTrack,
        attachDesktop,
        report,
      })
    }),
  )
}
