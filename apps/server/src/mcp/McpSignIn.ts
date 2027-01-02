import { ExtensionInvalid } from "@humanity/contracts"
import { Context, Effect, FileSystem, Layer, Option, Schema, Semaphore } from "effect"
import { createHash, randomBytes } from "node:crypto"
import { join } from "node:path"
import { ServerConfig } from "../ServerConfig.ts"
import { decode } from "../unknown.ts"
import {
  discoverSignIn,
  newVerifier,
  registerClient,
  requestTokens,
  type SignInClient,
  SignInFailed,
  type SignInServer,
  signInPage,
} from "./oauth.ts"
import { parseJson } from "./request.ts"

export const MCP_SIGN_IN_PATH = "/mcp/signed-in"

const PENDING_MS = 10 * 60_000
/** A token this close to its end could run out on the way. */
const REFRESH_EARLY_MS = 60_000

const StoredSignIn = Schema.Struct({
  name: Schema.String,
  url: Schema.String,
  tokenEndpoint: Schema.String,
  resource: Schema.String,
  clientId: Schema.String,
  clientSecret: Schema.optional(Schema.String),
  clientAuth: Schema.Literals(["none", "client_secret_post", "client_secret_basic"]),
  accessToken: Schema.String,
  refreshToken: Schema.optional(Schema.String),
  expiresAt: Schema.optional(Schema.Number),
})
type StoredSignIn = typeof StoredSignIn.Type

const decodeStored = decode(StoredSignIn)

interface PendingSignIn {
  readonly target: SignInTarget
  readonly server: SignInServer
  readonly client: SignInClient
  readonly verifier: string
  readonly startedAt: number
}

/** A sign-in belongs to a server's name and address: another address never gets its token. */
export interface SignInTarget {
  readonly name: string
  readonly url: string
}

/** A server Humanity is signed in to. The agent only learns the gateway's address. */
export interface McpUpstream extends SignInTarget {
  readonly headers: Readonly<Record<string, string>>
}

export type SignInOutcome =
  | { readonly _tag: "SignedIn"; readonly name: string }
  | { readonly _tag: "Refused"; readonly name: string | undefined; readonly reason: string }

const keyOf = ({ name, url }: SignInTarget) =>
  createHash("sha256").update(`${name}\0${url}`).digest("hex").slice(0, 32)

const reasonOf = (cause: unknown) =>
  cause instanceof SignInFailed ? cause.message : "It could not be reached."

/** Humanity's sign-ins to MCP servers, one owner-only file each. Only the gateway reads a token. */
export class McpSignIn extends Context.Service<
  McpSignIn,
  {
    readonly offered: (target: SignInTarget) => Effect.Effect<boolean>
    /** The page to sign in on. */
    readonly start: (target: SignInTarget) => Effect.Effect<string, ExtensionInvalid>
    /** What the sign-in page sent the browser back with. */
    readonly finish: (answer: URLSearchParams) => Effect.Effect<SignInOutcome>
    readonly signedIn: (target: SignInTarget) => Effect.Effect<boolean>
    /** `refused` is a token the server no longer takes. */
    readonly accessToken: (
      target: SignInTarget,
      refused?: string,
    ) => Effect.Effect<string | undefined>
    readonly signOut: (target: SignInTarget) => Effect.Effect<void>
    readonly rename: (from: SignInTarget, to: SignInTarget) => Effect.Effect<void>
  }
>()("humanity/McpSignIn") {
  static readonly layer = Layer.effect(
    McpSignIn,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const config = yield* ServerConfig
      const redirectUri = `http://${config.host}:${config.port}${MCP_SIGN_IN_PATH}`
      const pending = new Map<string, PendingSignIn>()
      const held = new Map<string, StoredSignIn>()
      const locks = new Map<string, Semaphore.Semaphore>()

      const pathOf = (target: SignInTarget) => join(config.mcpSignInsDir, `${keyOf(target)}.json`)

      const locked = (target: SignInTarget) => {
        const key = keyOf(target)
        const lock = locks.get(key) ?? Semaphore.makeUnsafe(1)
        locks.set(key, lock)
        return lock.withPermits(1)
      }

      const read = (target: SignInTarget) =>
        Effect.gen(function* () {
          const known = held.get(keyOf(target))
          if (known !== undefined) return known
          const text = yield* fs.readFileString(pathOf(target)).pipe(Effect.orElseSucceed(() => ""))
          const stored = Option.getOrUndefined(decodeStored(parseJson(text)))
          if (stored?.name !== target.name || stored.url !== target.url) return undefined
          held.set(keyOf(target), stored)
          return stored
        })

      const write = (stored: StoredSignIn) =>
        Effect.gen(function* () {
          // A refresh token works once: what could not be saved still has to be used from memory.
          held.set(keyOf(stored), stored)
          const path = pathOf(stored)
          yield* fs.makeDirectory(config.mcpSignInsDir, { recursive: true, mode: 0o700 })
          yield* fs.writeFileString(`${path}.new`, JSON.stringify(stored), { mode: 0o600 })
          yield* fs.rename(`${path}.new`, path)
        })

      const keep = (stored: StoredSignIn) =>
        Effect.catch(write(stored), (error) =>
          Effect.logWarning("An MCP sign-in was not saved", stored.name, error.message),
        )

      const forget = (target: SignInTarget) =>
        Effect.gen(function* () {
          held.delete(keyOf(target))
          yield* fs.remove(pathOf(target), { force: true }).pipe(Effect.orDie)
        })

      const dropPending = (target: SignInTarget) =>
        Effect.sync(() => {
          for (const [state, each] of pending) {
            const old = Date.now() - each.startedAt > PENDING_MS
            if (old || keyOf(each.target) === keyOf(target)) pending.delete(state)
          }
        })

      const offered = ({ url }: SignInTarget) =>
        Effect.promise(() => discoverSignIn(url).then((found) => found !== undefined))

      const start = (target: SignInTarget) =>
        Effect.gen(function* () {
          yield* dropPending(target)
          return yield* Effect.tryPromise({
            try: async () => {
              const server = await discoverSignIn(target.url)
              if (server === undefined) throw new SignInFailed("It offers no sign-in.")
              const client = await registerClient(server, redirectUri)
              const state = randomBytes(32).toString("base64url")
              const verifier = newVerifier()
              pending.set(state, { target, server, client, verifier, startedAt: Date.now() })
              return signInPage(server, client, { redirectUri, state, verifier })
            },
            catch: (cause) => new ExtensionInvalid({ reason: reasonOf(cause) }),
          })
        }).pipe(Effect.withSpan("McpSignIn.start"))

      const finish = (answer: URLSearchParams) =>
        Effect.gen(function* () {
          const state = answer.get("state") ?? ""
          const waiting = pending.get(state)
          pending.delete(state)
          if (waiting === undefined || Date.now() - waiting.startedAt > PENDING_MS) {
            return {
              _tag: "Refused",
              name: undefined,
              reason: "This sign-in is no longer open. Start it again in Humanity.",
            } satisfies SignInOutcome
          }
          const { target, server, client, verifier } = waiting
          const refuse = (reason: string): SignInOutcome => ({
            _tag: "Refused",
            name: target.name,
            reason,
          })
          const issuer = answer.get("iss")
          // Another server's answer must not be traded for a token here (RFC 9207).
          if (issuer === null ? server.namesIssuer : issuer !== server.issuer) {
            return refuse("The answer came from another server.")
          }
          const code = answer.get("code")
          if (code === null) {
            return refuse(
              answer.get("error") === "access_denied"
                ? "You did not allow it."
                : "The server did not complete it.",
            )
          }
          return yield* Effect.tryPromise({
            try: () =>
              requestTokens(server.tokenEndpoint, client, {
                grant_type: "authorization_code",
                code,
                redirect_uri: redirectUri,
                code_verifier: verifier,
                resource: server.resource,
              }),
            catch: reasonOf,
          }).pipe(
            Effect.flatMap((tokens) =>
              locked(target)(
                keep({
                  ...target,
                  ...client,
                  ...tokens,
                  tokenEndpoint: server.tokenEndpoint,
                  resource: server.resource,
                }),
              ),
            ),
            Effect.as({ _tag: "SignedIn", name: target.name } satisfies SignInOutcome),
            Effect.catch((reason) => Effect.succeed(refuse(reason))),
          )
        }).pipe(Effect.withSpan("McpSignIn.finish"))

      const signedIn = (target: SignInTarget) =>
        Effect.map(read(target), (stored) => stored !== undefined)

      const accessToken = (target: SignInTarget, refused?: string) =>
        locked(target)(
          Effect.gen(function* () {
            const stored = yield* read(target)
            if (stored === undefined) return undefined
            const { accessToken: token, expiresAt, refreshToken } = stored
            const left = expiresAt === undefined ? Infinity : expiresAt - Date.now()
            if (token !== refused && left > REFRESH_EARLY_MS) return token
            const usable = token !== refused && left > 0 ? token : undefined
            if (refreshToken === undefined) return usable
            return yield* Effect.tryPromise({
              try: () =>
                requestTokens(stored.tokenEndpoint, stored, {
                  grant_type: "refresh_token",
                  refresh_token: refreshToken,
                  resource: stored.resource,
                }),
              catch: (cause) => cause,
            }).pipe(
              Effect.flatMap((tokens) =>
                Effect.as(
                  keep({
                    ...stored,
                    ...tokens,
                    refreshToken: tokens.refreshToken ?? refreshToken,
                  }),
                  tokens.accessToken,
                ),
              ),
              Effect.catch((cause) =>
                cause instanceof SignInFailed && cause.ended
                  ? Effect.as(forget(target), undefined)
                  : Effect.succeed(usable),
              ),
            )
            // A refresh token is spent once it is sent: an agent that hangs up must not lose its answer.
          }).pipe(Effect.uninterruptible),
        ).pipe(Effect.withSpan("McpSignIn.accessToken"))

      const signOut = (target: SignInTarget) =>
        Effect.andThen(dropPending(target), locked(target)(forget(target)))

      const rename = (from: SignInTarget, to: SignInTarget) =>
        locked(from)(
          Effect.gen(function* () {
            const stored = yield* read(from)
            yield* dropPending(from)
            if (stored === undefined) return
            if (from.url === to.url) yield* keep({ ...stored, name: to.name })
            yield* forget(from)
          }),
        )

      return McpSignIn.of({ offered, start, finish, signedIn, accessToken, signOut, rename })
    }),
  )
}
