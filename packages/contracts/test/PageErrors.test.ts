import { describe, expect, it } from "vitest"
import {
  addPageIssue,
  describePageIssue,
  filterPageIssues,
  MAX_PAGE_ISSUES,
  type NewPageIssue,
  type PageIssue,
  pageIssuesMessage,
} from "../src/index.ts"

const consoleError = (message: string, line = 3): NewPageIssue => ({
  kind: "console",
  at: "2026-12-14T10:00:00.000Z",
  message,
  source: "http://localhost:5173/src/main.ts",
  line,
})

const failedRequest = (status: number | null): NewPageIssue => ({
  kind: "network",
  at: "2026-12-14T10:00:01.000Z",
  method: "GET",
  url: "http://localhost:5173/api/reports?range=7d",
  status,
  errorText: status === null ? "net::ERR_CONNECTION_REFUSED" : "Internal Server Error",
  durationMs: 41.6,
})

describe("page issues", () => {
  it("keeps the newest issues only, with ids that keep counting", () => {
    let issues: ReadonlyArray<PageIssue> = []
    for (let index = 0; index < MAX_PAGE_ISSUES + 5; index++) {
      issues = addPageIssue(issues, consoleError(`error ${index}`))
    }
    expect(issues).toHaveLength(MAX_PAGE_ISSUES)
    expect(issues[0]?.kind === "console" && issues[0].message).toBe("error 5")
    expect(issues.at(-1)?.id).toBe(MAX_PAGE_ISSUES + 5)
  })

  it("filters console errors apart from failed requests", () => {
    const issues = [consoleError("boom"), failedRequest(500), failedRequest(null)].reduce(
      addPageIssue,
      [] as ReadonlyArray<PageIssue>,
    )
    expect(filterPageIssues(issues, "network")).toHaveLength(2)
    expect(filterPageIssues(issues, "console")).toHaveLength(1)
    expect(filterPageIssues(issues, "all")).toHaveLength(3)
  })

  it("describes a failed request with its status and time", () => {
    const [issue] = addPageIssue([], failedRequest(500))
    expect(issue && describePageIssue(issue)).toBe(
      "[network] GET http://localhost:5173/api/reports?range=7d 500 Internal Server Error in 42ms",
    )
  })

  it("puts the issues in a fence their backticks cannot close", () => {
    const issues = [
      consoleError("Uncaught TypeError: x is undefined"),
      consoleError("```nested```", 0),
    ].reduce(addPageIssue, [] as ReadonlyArray<PageIssue>)
    expect(pageIssuesMessage("http://localhost:5173/", issues)).toBe(
      [
        "The page at http://localhost:5173/ had 2 console errors:",
        "````text",
        "[console] Uncaught TypeError: x is undefined (http://localhost:5173/src/main.ts:3)",
        "[console] ```nested``` (http://localhost:5173/src/main.ts)",
        "````",
      ].join("\n"),
    )
  })
})
