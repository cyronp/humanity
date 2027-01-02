import {
  type AddedOutsideApp,
  ExtensionInvalid,
  MAX_OUTSIDE_APP_NAME,
  OutsideApp,
} from "@humanity/contracts"
import { Context, Effect, FileSystem, Layer, Option, Schema, Semaphore } from "effect"
import { createHash, randomBytes, randomUUID } from "node:crypto"
import { ServerConfig } from "../ServerConfig.ts"
import { decode } from "../unknown.ts"
import { parseJson } from "./request.ts"

export const OUTSIDE_PATH = "/mcp/apps"

const BEARER = "Bearer "
const USED_AGAIN_AFTER_MS = 60_000

const OutsideAppRecord = Schema.Struct({
  ...OutsideApp.fields,
  /** The key itself is never kept. */
  keyHash: Schema.String,
  threads: Schema.Array(Schema.String),
})
export type OutsideAppRecord = typeof OutsideAppRecord.Type

const decodeApps = decode(Schema.Array(OutsideAppRecord))

const hashOf = (key: string) => createHash("sha256").update(key).digest("hex")

const shown = ({ id, name, createdAt, lastUsedAt }: OutsideAppRecord): OutsideApp => ({
  id,
  name,
  createdAt,
  lastUsedAt,
})

/** The apps outside Humanity that the human lets open threads, in an owner-only file. */
export class OutsideApps extends Context.Service<
  OutsideApps,
  {
    readonly list: Effect.Effect<ReadonlyArray<OutsideApp>>
    readonly add: (name: string) => Effect.Effect<AddedOutsideApp, ExtensionInvalid>
    readonly remove: (id: string) => Effect.Effect<void>
    readonly appFor: (
      authorization: string | undefined,
    ) => Effect.Effect<OutsideAppRecord | undefined>
    readonly opened: (appId: string, threadId: string) => boolean
    readonly keepThread: (appId: string, threadId: string) => Effect.Effect<void>
  }
>()("humanity/OutsideApps") {
  static readonly layer = Layer.effect(
    OutsideApps,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const config = yield* ServerConfig
      const path = config.outsideAppsPath
      const lock = Semaphore.makeUnsafe(1)

      let apps: ReadonlyArray<OutsideAppRecord> = yield* fs.readFileString(path).pipe(
        Effect.map((text) => Option.getOrElse(decodeApps(parseJson(text)), () => [])),
        Effect.orElseSucceed((): ReadonlyArray<OutsideAppRecord> => []),
      )

      const save = (next: ReadonlyArray<OutsideAppRecord>) =>
        fs.writeFileString(`${path}.new`, JSON.stringify(next, null, 2), { mode: 0o600 }).pipe(
          Effect.andThen(fs.rename(`${path}.new`, path)),
          Effect.andThen(
            Effect.sync(() => {
              apps = next
            }),
          ),
        )

      const change = (id: string, to: (app: OutsideAppRecord) => OutsideAppRecord) =>
        lock.withPermits(1)(
          Effect.suspend(() => save(apps.map((app) => (app.id === id ? to(app) : app)))),
        )

      const add = (name: string) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const wanted = name.trim()
            if (wanted === "" || wanted.length > MAX_OUTSIDE_APP_NAME) {
              return yield* new ExtensionInvalid({
                reason: `Give it a name of up to ${MAX_OUTSIDE_APP_NAME} characters.`,
              })
            }
            if (apps.some((app) => app.name.toLowerCase() === wanted.toLowerCase())) {
              return yield* new ExtensionInvalid({ reason: `There already is a "${wanted}".` })
            }
            const key = randomBytes(32).toString("base64url")
            const app: OutsideAppRecord = {
              id: randomUUID(),
              name: wanted,
              createdAt: new Date().toISOString(),
              lastUsedAt: null,
              keyHash: hashOf(key),
              threads: [],
            }
            yield* save([...apps, app]).pipe(
              Effect.mapError(() => new ExtensionInvalid({ reason: "It could not be saved." })),
            )
            return {
              app: shown(app),
              url: `http://${config.host}:${config.port}${OUTSIDE_PATH}`,
              key,
            }
          }),
        )

      const appFor = (authorization: string | undefined) =>
        Effect.gen(function* () {
          if (authorization?.startsWith(BEARER) !== true) return undefined
          const hash = hashOf(authorization.slice(BEARER.length))
          const app = apps.find((each) => each.keyHash === hash)
          if (app === undefined) return undefined
          const now = Date.now()
          if (app.lastUsedAt === null || now - Date.parse(app.lastUsedAt) > USED_AGAIN_AFTER_MS) {
            const lastUsedAt = new Date(now).toISOString()
            yield* change(app.id, (each) => ({ ...each, lastUsedAt })).pipe(Effect.ignore)
          }
          return app
        })

      return OutsideApps.of({
        list: Effect.sync(() => apps.map(shown)),
        add,
        remove: (id) =>
          lock.withPermits(1)(
            Effect.suspend(() => save(apps.filter((app) => app.id !== id))).pipe(Effect.orDie),
          ),
        appFor,
        opened: (appId, threadId) =>
          apps.find((app) => app.id === appId)?.threads.includes(threadId) === true,
        keepThread: (appId, threadId) =>
          change(appId, (app) => ({ ...app, threads: [...app.threads, threadId] })).pipe(
            Effect.catch((error) =>
              Effect.logWarning("An outside app's thread was not saved", error.message),
            ),
          ),
      })
    }),
  )
}
