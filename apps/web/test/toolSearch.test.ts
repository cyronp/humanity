import { describe, expect, it } from "vitest"
import { toolSearch } from "../src/features/tools/toolSearch.ts"

const found = (content: string, isError = false) => ({ toolUseId: "search", content, isError })

describe("tool search row", () => {
  it("groups the tools a search found by the app they belong to", () => {
    const result = toolSearch(
      { query: "pull request" },
      found("mcp__humanity__pr_merge\nmcp__humanity__ci_logs\nmcp__claude_ai_Google_Drive__read"),
    )
    expect(result.words).toBe("pull request")
    expect(result.apps).toEqual([
      { server: "humanity", name: "Humanity", tools: 2 },
      { server: "claude_ai_Google_Drive", name: "Google Drive", tools: 1 },
    ])
    expect(result.tools.map((tool) => tool.label)).toEqual(["PR merge", "CI logs", "read"])
  })

  it("names the picked tools before the answer comes", () => {
    const result = toolSearch({ query: "select:mcp__github__get_issue, WebFetch" }, undefined)
    expect(result.words).toBeUndefined()
    expect(result.apps).toEqual([{ server: "github", name: "GitHub", tools: 1 }])
    expect(result.tools.map((tool) => tool.label)).toEqual(["get issue", "WebFetch"])
  })

  it("falls back to the words when nothing was found", () => {
    const result = toolSearch({ query: "deploy" }, found("No matching deferred tools found"))
    expect(result).toEqual({ words: "deploy", tools: [], apps: [] })
    expect(toolSearch({ query: "deploy" }, found("Failed", true)).tools).toEqual([])
  })
})
