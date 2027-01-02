import { describe, expect, it } from "vitest"
import { parseAgentMcpJson, parseCodexMcpToml } from "../src/extensions/agentMcpDiscovery.ts"

describe("agent MCP config discovery", () => {
  it("parses JSON configs, preserves env references, and masks literal secrets", () => {
    const json = JSON.stringify({
      mcpServers: {
        github: {
          type: "http",
          url: "https://api.githubcopilot.com/mcp/",
          headers: {
            Authorization: "Bearer ${GITHUB_TOKEN}",
            "X-Api-Key": "secret-literal-value",
          },
        },
        postgres: {
          command: "npx",
          args: ["-y", "@modelcontextprotocol/server-postgres"],
          env: {
            DATABASE_URL: "postgres://user:pass@localhost/db",
            SAFE_REF: "${PG_URL}",
          },
        },
      },
    })

    const servers = parseAgentMcpJson(json)
    expect(servers).toHaveLength(2)

    const github = servers.find((s) => s.name === "github")
    expect(github?.transport._tag).toBe("http")
    expect(github?.valuesToEnter).toEqual(["X-Api-Key"])
    expect(github?.headerValues).toEqual({
      Authorization: "Bearer ${GITHUB_TOKEN}",
      "X-Api-Key": "",
    })

    const postgres = servers.find((s) => s.name === "postgres")
    expect(postgres?.transport._tag).toBe("stdio")
    expect(postgres?.valuesToEnter).toEqual(["DATABASE_URL"])
    expect(postgres?.envValues).toEqual({
      DATABASE_URL: "",
      SAFE_REF: "${PG_URL}",
    })
  })

  it("parses Codex config.toml [mcp_servers.*] entries", () => {
    const toml = `
[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"

[mcp_servers.linear.http_headers]
Authorization = "Bearer literal-token"

[mcp_servers.playwright]
command = "npx"
args = ["-y", "@playwright/mcp@latest"]
`
    const servers = parseCodexMcpToml(toml)
    expect(servers).toHaveLength(2)
    const linear = servers.find((s) => s.name === "linear")
    expect(linear?.transport).toEqual({
      _tag: "http",
      url: "https://mcp.linear.app/mcp",
      headers: ["Authorization"],
    })
    expect(linear?.valuesToEnter).toEqual(["Authorization"])

    const playwright = servers.find((s) => s.name === "playwright")
    expect(playwright?.transport).toEqual({
      _tag: "stdio",
      command: "npx",
      args: ["-y", "@playwright/mcp@latest"],
      env: [],
    })
  })

  it("reads Codex's own ways to write arguments and to name a token's variable", () => {
    const [local, remote, off] = parseCodexMcpToml(`
model = "gpt-5" # a comment
[mcp_servers.local]
command = "npx"
args = [
  "-y", # yes
  "server, with a comma",
]
env = { "MODE" = "fast" }
env_vars = ["HOME_TOKEN", { name = "OTHER", source = "local" }]

[mcp_servers.remote]
url = "https://mcp.example.dev/mcp"
bearer_token_env_var = "EXAMPLE_TOKEN"
env_http_headers = { "X-Team" = "TEAM_ID" }

[mcp_servers."off"]
command = "off"
enabled = false
`)
    expect(local?.transport).toEqual({
      _tag: "stdio",
      command: "npx",
      args: ["-y", "server, with a comma"],
      env: ["HOME_TOKEN", "OTHER", "MODE"],
    })
    expect(local?.envValues).toMatchObject({ HOME_TOKEN: "${HOME_TOKEN:-}" })
    expect(local?.valuesToEnter).toEqual(["MODE"])
    expect(remote?.headerValues).toEqual({
      "X-Team": "${TEAM_ID:-}",
      Authorization: "Bearer ${EXAMPLE_TOKEN}",
    })
    expect(remote?.valuesToEnter).toEqual([])
    expect(off?.disabled).toBe(true)
    expect(parseCodexMcpToml("[mcp_servers.broken")).toEqual([])
  })

  it("never shows a key written in the arguments or the address", () => {
    const keys = ["s3cret-value", "abcDEF0123456789abcDEF0123", "hunter2pass"]
    const servers = parseAgentMcpJson(
      JSON.stringify({
        mcpServers: {
          flag: { command: "a", args: ["--api-key", keys[0], "--verbose", "yes"] },
          joined: { command: "a", args: [`--token=${keys[0]}`, "--port=80", "API_KEY=${KEY}"] },
          header: { command: "npx", args: ["mcp-remote", "--header", `X-Api-Key: ${keys[0]}`] },
          database: { command: "a", args: [`postgres://me:${keys[2]}@db.example/app`] },
          query: { url: `https://mcp.example.dev/mcp?project=7&apiKey=${keys[0]}` },
          path: { url: `https://mcp.example.dev/s/${keys[1]}/mcp` },
          user: { url: `https://me:${keys[2]}@mcp.example.dev/mcp` },
        },
      }),
    )
    for (const key of keys) expect(JSON.stringify(servers)).not.toContain(key)
    expect(servers.map(({ valuesToEnter }) => valuesToEnter)).toEqual([
      ["--api-key"],
      ["--token"],
      ["X-Api-Key"],
      ["an argument"],
      ["apiKey"],
      ["the address"],
      ["the address"],
    ])
    expect(servers[0]?.transport).toMatchObject({
      args: ["--api-key", "<value>", "--verbose", "yes"],
    })
    expect(servers[1]?.transport).toMatchObject({
      args: ["--token=<value>", "--port=80", "API_KEY=${KEY}"],
    })
    expect(servers[4]?.transport).toMatchObject({
      url: "https://mcp.example.dev/mcp?project=7&apiKey=<value>",
    })
  })

  it("leaves addresses and arguments without a key as they are", () => {
    for (const url of [
      "https://api.githubcopilot.com/mcp/",
      "https://mcp.example.dev/mcp?read_only=true&key=${KEY}",
      "http://127.0.0.1:3000/mcp#top",
    ]) {
      const [server] = parseAgentMcpJson(JSON.stringify({ mcpServers: { a: { url } } }))
      expect(server).toMatchObject({ transport: { url }, valuesToEnter: [] })
    }
  })

  it("reads a config with comments and a last comma", () => {
    const servers = parseAgentMcpJson(`{
      // what VS Code writes
      "servers": {
        "docs": { "type": "http", "url": "https://docs.dev/mcp", /* why */ },
        "live": { "type": "ws", "url": "wss://live.dev" },
      },
    }`)
    expect(servers.map(({ name }) => name)).toEqual(["docs"])
  })
})
