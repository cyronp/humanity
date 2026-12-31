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
})
