import { Effect } from "effect"
import { createHash } from "node:crypto"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"

export interface FakeSignInServer {
  readonly url: string
  readonly origin: string
  /** The Authorization header of each MCP request. */
  readonly seen: Array<string>
  readonly grants: Array<string>
  readonly sessions: Array<string | undefined>
  /** Ends every access token given so far. */
  readonly expire: () => void
  /** Ends the sign-in itself. */
  readonly revoke: () => void
  /** What a browser does on the sign-in page: the address it is sent back to. */
  readonly approve: (page: string) => string
}

export interface FakeSignInOptions {
  readonly register?: boolean
  readonly issuer?: string
  readonly resource?: string
  readonly redirect?: string
}

const bodyOf = (request: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let text = ""
    request.on("data", (part) => (text += part))
    request.on("end", () => resolve(text))
  })

/** An MCP server that asks for a sign-in, and the server that gives it, in one. */
export const fakeSignInServer = (options: FakeSignInOptions = {}) =>
  Effect.acquireRelease(
    Effect.callback<FakeSignInServer & { readonly close: () => void }>((resume) => {
      const codes = new Map<string, URLSearchParams>()
      const seen: Array<string> = []
      const grants: Array<string> = []
      const sessions: Array<string | undefined> = []
      let origin = ""
      let issued = 0
      let access = ""
      let refresh = ""
      const json = (response: ServerResponse, status: number, body: unknown) =>
        response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body))

      const tokens = (response: ServerResponse) => {
        issued += 1
        access = `access-${issued}`
        refresh = `refresh-${issued}`
        json(response, 200, {
          access_token: access,
          refresh_token: refresh,
          token_type: "Bearer",
          expires_in: 3600,
        })
      }

      const server = createServer((request, response) => {
        void (async () => {
          const body = await bodyOf(request)
          const path = request.url ?? ""
          if (path === "/.well-known/oauth-protected-resource/mcp") {
            return json(response, 200, {
              resource: options.resource ?? `${origin}/mcp`,
              authorization_servers: [origin],
              scopes_supported: ["read"],
            })
          }
          if (path === "/.well-known/oauth-authorization-server") {
            return json(response, 200, {
              issuer: options.issuer ?? origin,
              authorization_endpoint: `${origin}/authorize`,
              token_endpoint: `${origin}/token`,
              ...(options.register === false
                ? {}
                : { registration_endpoint: `${origin}/register` }),
              code_challenge_methods_supported: ["S256"],
              token_endpoint_auth_methods_supported: ["none"],
            })
          }
          if (path === "/register") {
            return json(response, 201, { ...JSON.parse(body), client_id: "humanity-1" })
          }
          if (path === "/token") {
            const form = new URLSearchParams(body)
            grants.push(form.get("grant_type") ?? "")
            const refused = () => json(response, 400, { error: "invalid_grant" })
            if (form.get("grant_type") === "refresh_token") {
              return form.get("refresh_token") === refresh ? tokens(response) : refused()
            }
            const asked = codes.get(form.get("code") ?? "")
            codes.delete(form.get("code") ?? "")
            const challenge = createHash("sha256")
              .update(form.get("code_verifier") ?? "")
              .digest("base64url")
            return asked !== undefined &&
              asked.get("code_challenge") === challenge &&
              asked.get("redirect_uri") === form.get("redirect_uri") &&
              asked.get("resource") === form.get("resource")
              ? tokens(response)
              : refused()
          }
          if (path !== "/mcp") return response.writeHead(404).end()
          const given = request.headers.authorization ?? ""
          seen.push(given)
          if (access === "" || given !== `Bearer ${access}`) {
            return response
              .writeHead(401, {
                "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
              })
              .end()
          }
          if (options.redirect !== undefined) {
            return response.writeHead(307, { Location: options.redirect }).end()
          }
          const { id, method } = JSON.parse(body)
          if (id === undefined) return response.writeHead(202).end()
          const session = request.headers["mcp-session-id"]
          sessions.push(typeof session === "string" ? session : undefined)
          response.setHeader("Mcp-Session-Id", "s1")
          const result =
            method === "initialize"
              ? { protocolVersion: "2025-11-25", capabilities: { tools: {} } }
              : { tools: [{ name: "issues" }] }
          return json(response, 200, { jsonrpc: "2.0", id, result })
        })()
      })
      server.listen(0, "127.0.0.1", () => {
        const address = server.address()
        origin = `http://127.0.0.1:${typeof address === "object" && address !== null ? address.port : 0}`
        resume(
          Effect.succeed({
            url: `${origin}/mcp`,
            origin,
            seen,
            grants,
            sessions,
            expire: () => {
              access = ""
            },
            revoke: () => {
              access = ""
              refresh = ""
            },
            approve: (page) => {
              const asked = new URL(page).searchParams
              const code = `code-${codes.size + 1}`
              codes.set(code, asked)
              const back = new URL(asked.get("redirect_uri") ?? "")
              back.searchParams.set("code", code)
              back.searchParams.set("state", asked.get("state") ?? "")
              return `${back.pathname}${back.search}`
            },
            close: () => {
              server.closeAllConnections()
              server.close()
            },
          }),
        )
      })
    }),
    ({ close }) => Effect.sync(close),
  )
