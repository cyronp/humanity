import { addPageIssue, type NewPageIssue, type PageIssue } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  formatInspection,
  issuesReport,
  pngSize,
  toBase64,
} from "../src/features/browser/agentActions.ts"
import { issuesSummary } from "../src/features/browser/IssuesDrawer.tsx"
import { issueLinesOf } from "../src/features/tools/renderers/preview.tsx"

const issues = (
  [
    {
      kind: "console",
      at: "2026-12-14T10:00:01.000Z",
      message: "TypeError: Cannot read properties of undefined (reading 'total')",
      source: "http://localhost:5173/src/Revenue.tsx",
      line: 42,
    },
    {
      kind: "network",
      at: "2026-12-14T10:00:02.000Z",
      method: "GET",
      url: "http://localhost:5173/api/reports?range=7d",
      status: 500,
      errorText: "Internal Server Error",
      durationMs: 88,
    },
    {
      kind: "network",
      at: "2026-12-14T10:00:03.000Z",
      method: "GET",
      url: "http://localhost:5173/favicon.svg",
      status: 404,
      errorText: "Not Found",
      durationMs: 3,
    },
  ] satisfies ReadonlyArray<NewPageIssue>
).reduce(addPageIssue, [] as ReadonlyArray<PageIssue>)

describe("the agent's view of the page's errors", () => {
  it("numbers each issue and gives a cursor", () => {
    const report = issuesReport("http://localhost:5173/", issues, null, "all")
    expect(report.split("\n")).toEqual([
      "http://localhost:5173/: 3 issues, oldest first.",
      "#1 10:00:01 [console] TypeError: Cannot read properties of undefined (reading 'total') (http://localhost:5173/src/Revenue.tsx:42)",
      "#2 10:00:02 [network] GET http://localhost:5173/api/reports?range=7d 500 Internal Server Error in 88ms",
      "#3 10:00:03 [network] GET http://localhost:5173/favicon.svg 404 Not Found in 3ms",
      "Cursor: 3. Pass since: 3 to read only newer ones.",
    ])
  })

  it("reads only what is newer than the cursor, of one kind", () => {
    expect(issuesReport("http://localhost:5173/", issues, 1, "console")).toBe(
      "http://localhost:5173/: no console errors after #1. Cursor: 3.",
    )
    expect(issuesReport("http://localhost:5173/", issues, 1, "network")).toContain("2 issues")
  })

  it("is what the tool card reads back as badges", () => {
    const lines = issueLinesOf(issuesReport("http://localhost:5173/", issues, null, "all"))
    expect(lines.map((line) => [line.kind, line.status])).toEqual([
      ["console", null],
      ["network", "500"],
      ["network", "404"],
    ])
  })

  it("sums the drawer's issues by kind", () => {
    expect(issuesSummary(issues)).toBe("1 console error · 2 failed requests")
  })
})

describe("screenshots", () => {
  it("reads a PNG's size from its header", () => {
    const header = new Uint8Array(24)
    header.set([0x89, 0x50, 0x4e, 0x47])
    new DataView(header.buffer).setUint32(16, 1280)
    new DataView(header.buffer).setUint32(20, 720)
    expect(pngSize(header)).toEqual({ width: 1280, height: 720 })
    expect(pngSize(new Uint8Array(4))).toBeUndefined()
  })

  it("encodes large captures in base64", () => {
    const bytes = new Uint8Array(100_000).map((_, index) => index % 256)
    expect(atob(toBase64(bytes)).length).toBe(100_000)
  })
})

describe("inspecting the page", () => {
  it("describes matched elements with their component and source", () => {
    const text = formatInspection({
      kind: "selector",
      url: "http://localhost:5173/",
      selector: "button.primary",
      total: 1,
      elements: [
        {
          tag: "button",
          id: "",
          classes: "primary large",
          text: "Export CSV",
          attributes: [["type", "button"]],
          box: { x: 12, y: 40, width: 120, height: 32 },
          visible: true,
          styles: [
            ["display", "flex"],
            ["z-index", "auto"],
          ],
          component: "ExportButton",
          source: "src/invoices/ExportButton.tsx:18",
          stack: null,
        },
      ],
    })
    expect(text.split("\n")).toEqual([
      '1 element on http://localhost:5173/ matches "button.primary":',
      "1. <button.primary.large> at 12,40 120×32",
      "   component: ExportButton (src/invoices/ExportButton.tsx:18)",
      "   text: Export CSV",
      '   attributes: type="button"',
      "   styles: display: flex",
    ])
  })

  it("says when a selector is not valid", () => {
    expect(formatInspection({ kind: "invalid", selector: "##", reason: "bad" })).toBe(
      '"##" is not a valid CSS selector: bad',
    )
  })
})
