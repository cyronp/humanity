import { createHash, randomBytes } from "node:crypto"
import { isRecord } from "../unknown.ts"
import { parseJson, readText, requestSameOrigin } from "./request.ts"

const REQUEST_TIMEOUT_MS = 15_000

type ClientAuth = "none" | "client_secret_post" | "client_secret_basic"

/** How a server takes sign-ins (RFC 9728 and RFC 8414). */
export interface SignInServer {
  readonly issuer: string
  /** What the token is asked for (RFC 8707), so it works nowhere else. */
  readonly resource: string
  readonly authorizationEndpoint: string
  readonly tokenEndpoint: string
  readonly registrationEndpoint: string | undefined
  readonly scopes: ReadonlyArray<string>
  readonly clientAuth: ClientAuth
  readonly namesIssuer: boolean
}

export interface SignInClient {
  readonly clientId: string
  readonly clientSecret?: string | undefined
  readonly clientAuth: ClientAuth
}

export interface Tokens {
  readonly accessToken: string
  readonly refreshToken?: string | undefined
  readonly expiresAt?: number | undefined
}

export class SignInFailed extends Error {
  readonly _tag = "SignInFailed"
  /** The server took the sign-in back, so asking again is no use. */
  readonly ended: boolean
  constructor(reason: string, ended = false) {
    super(reason)
    this.ended = ended
  }
}

const isLoopback = (url: URL) =>
  url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]"

/** Codes and tokens go only over https, or to this computer when the server itself runs on it. */
const destination = (text: unknown, server: URL): string | undefined => {
  if (typeof text !== "string" || !URL.canParse(text)) return undefined
  const url = new URL(text)
  if (url.username !== "" || url.password !== "") return undefined
  const safe = url.protocol === "https:" || (url.protocol === "http:" && isLoopback(url))
  return safe && (isLoopback(server) || !isLoopback(url)) ? url.href : undefined
}

const without = (text: string) => text.replace(/\/$/, "")
const sameIdentifier = (left: string, right: string) => without(left) === without(right)

const request = (url: string, init: RequestInit = {}) =>
  requestSameOrigin(url, {
    ...init,
    headers: { Accept: "application/json", ...init.headers },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

const metadata = async (url: string): Promise<Record<string, unknown> | undefined> => {
  try {
    const response = await request(url)
    const body = parseJson(await readText(response))
    return response.status === 200 && isRecord(body) ? body : undefined
  } catch {
    return undefined
  }
}

const strings = (value: unknown): ReadonlyArray<string> | undefined =>
  Array.isArray(value) ? value.filter((each) => typeof each === "string") : undefined

/** What a server says when it refuses: where its metadata is, and the scopes it wants. */
const challengeOf = async (server: URL) => {
  try {
    const response = await request(server.href, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    })
    await response.body?.cancel()
    const said = response.status === 401 ? (response.headers.get("www-authenticate") ?? "") : ""
    const named = destination(/resource_metadata="([^"]+)"/i.exec(said)?.[1], server)
    return {
      metadata: named !== undefined && new URL(named).origin === server.origin ? named : undefined,
      scopes: /\bscope="([^"]+)"/i.exec(said)?.[1]?.split(" "),
    }
  } catch {
    return { metadata: undefined, scopes: undefined }
  }
}

/** The metadata must be about this server, or another's sign-in could stand in for it. */
const covers = (resource: string, server: URL) => {
  if (!URL.canParse(resource)) return false
  const named = new URL(resource)
  const path = without(named.pathname)
  return (
    named.origin === server.origin &&
    (server.pathname === path || server.pathname.startsWith(`${path}/`))
  )
}

const pathOf = (url: URL) => (url.pathname === "/" ? "" : without(url.pathname))

/** Undefined for a server that offers no sign-in. */
export const discoverSignIn = async (address: string): Promise<SignInServer | undefined> => {
  if (!URL.canParse(address)) return undefined
  const server = new URL(address)
  if (destination(address, server) === undefined) return undefined
  const challenge = await challengeOf(server)
  const wellKnown = `${server.origin}/.well-known/oauth-protected-resource`
  const about =
    (challenge.metadata === undefined ? undefined : await metadata(challenge.metadata)) ??
    (await metadata(`${wellKnown}${pathOf(server)}`)) ??
    (pathOf(server) === "" ? undefined : await metadata(wellKnown))
  const resource = about?.["resource"]
  if (typeof resource === "string" && !covers(resource, server)) return undefined
  const issuerText = destination(
    strings(about?.["authorization_servers"])?.[0] ?? server.origin,
    server,
  )
  if (issuerText === undefined) return undefined
  const issuer = new URL(issuerText)
  const path = pathOf(issuer)
  const places = [
    `${issuer.origin}/.well-known/oauth-authorization-server${path}`,
    `${issuer.origin}/.well-known/openid-configuration${path}`,
    ...(path === "" ? [] : [`${issuer.origin}${path}/.well-known/openid-configuration`]),
  ]
  let found: Record<string, unknown> | undefined
  for (const place of places) {
    found = await metadata(place)
    if (found !== undefined) break
  }
  const named = found?.["issuer"]
  if (found === undefined || typeof named !== "string" || !sameIdentifier(named, issuer.href)) {
    return undefined
  }
  const authorizationEndpoint = destination(found["authorization_endpoint"], server)
  const tokenEndpoint = destination(found["token_endpoint"], server)
  const challenges = strings(found["code_challenge_methods_supported"])
  if (
    authorizationEndpoint === undefined ||
    tokenEndpoint === undefined ||
    (challenges !== undefined && !challenges.includes("S256"))
  ) {
    return undefined
  }
  const methods = strings(found["token_endpoint_auth_methods_supported"])
  const scopes = challenge.scopes ?? strings(about?.["scopes_supported"]) ?? []
  return {
    issuer: named,
    resource: typeof resource === "string" ? resource : address,
    authorizationEndpoint,
    tokenEndpoint,
    registrationEndpoint: destination(found["registration_endpoint"], server),
    // Without it some servers give no refresh token, and ask for a sign-in every hour.
    scopes: strings(found["scopes_supported"])?.includes("offline_access")
      ? [...new Set([...scopes, "offline_access"])]
      : scopes,
    clientAuth:
      methods === undefined || methods.includes("none")
        ? "none"
        : methods.includes("client_secret_post")
          ? "client_secret_post"
          : "client_secret_basic",
    namesIssuer: found["authorization_response_iss_parameter_supported"] === true,
  }
}

const reasonIn = (body: unknown, status: number) => {
  const said = isRecord(body) ? (body["error_description"] ?? body["error"]) : undefined
  return typeof said === "string" && said.trim() !== ""
    ? said.replace(/\s+/g, " ").trim().slice(0, 200)
    : `It answered with HTTP ${status}.`
}

export const registerClient = async (
  server: SignInServer,
  redirectUri: string,
): Promise<SignInClient> => {
  if (server.registrationEndpoint === undefined) {
    throw new SignInFailed("It only takes apps it already knows. Add a key from its site instead.")
  }
  const response = await request(server.registrationEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Humanity",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: server.clientAuth,
      ...(server.scopes.length === 0 ? {} : { scope: server.scopes.join(" ") }),
    }),
  })
  const body = parseJson(await readText(response))
  if (!response.ok || !isRecord(body) || typeof body["client_id"] !== "string") {
    throw new SignInFailed(`It did not accept Humanity: ${reasonIn(body, response.status)}`)
  }
  const secret = typeof body["client_secret"] === "string" ? body["client_secret"] : undefined
  const method = body["token_endpoint_auth_method"]
  return {
    clientId: body["client_id"],
    clientSecret: secret,
    clientAuth:
      secret === undefined
        ? "none"
        : method === "none" || method === "client_secret_post" || method === "client_secret_basic"
          ? method
          : server.clientAuth,
  }
}

export const newVerifier = () => randomBytes(32).toString("base64url")

export const signInPage = (
  server: SignInServer,
  client: SignInClient,
  options: { readonly redirectUri: string; readonly state: string; readonly verifier: string },
): string => {
  const url = new URL(server.authorizationEndpoint)
  const parameters = {
    response_type: "code",
    client_id: client.clientId,
    redirect_uri: options.redirectUri,
    state: options.state,
    code_challenge: createHash("sha256").update(options.verifier).digest("base64url"),
    code_challenge_method: "S256",
    resource: server.resource,
    ...(server.scopes.length === 0 ? {} : { scope: server.scopes.join(" ") }),
  }
  for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, value)
  return url.href
}

const ENDED = new Set(["invalid_grant", "invalid_client", "unauthorized_client"])

/** Trades a code, or a refresh token, for an access token. */
export const requestTokens = async (
  tokenEndpoint: string,
  client: SignInClient,
  grant: Readonly<Record<string, string>>,
): Promise<Tokens> => {
  const form = new URLSearchParams(grant)
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded" }
  const { clientId, clientSecret = "", clientAuth } = client
  if (clientAuth === "client_secret_basic") {
    const pair = `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`
    headers["Authorization"] = `Basic ${Buffer.from(pair).toString("base64")}`
  } else {
    form.set("client_id", clientId)
    if (clientAuth === "client_secret_post") form.set("client_secret", clientSecret)
  }
  const response = await request(tokenEndpoint, { method: "POST", headers, body: form.toString() })
  const body = parseJson(await readText(response))
  if (!response.ok || !isRecord(body) || typeof body["access_token"] !== "string") {
    const code = isRecord(body) ? body["error"] : undefined
    throw new SignInFailed(
      reasonIn(body, response.status),
      typeof code === "string" && ENDED.has(code),
    )
  }
  const lasts = Number(body["expires_in"])
  return {
    accessToken: body["access_token"],
    refreshToken: typeof body["refresh_token"] === "string" ? body["refresh_token"] : undefined,
    expiresAt: Number.isFinite(lasts) && lasts > 0 ? Date.now() + lasts * 1000 : undefined,
  }
}
