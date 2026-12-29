import { describe, expect, it } from "vitest"
import { bugReportMarkdown, draftBugReport, maskUrl, redactText } from "../src/index.ts"

describe("maskUrl", () => {
  it("hides passwords and sensitive values, and keeps the rest", () => {
    expect(maskUrl("https://ana:pw123@site.dev/a?page=2&access_token=abc#id_token=x")).toBe(
      "https://[hidden]@site.dev/a?page=2&access_token=[hidden]#id_token=[hidden]",
    )
    expect(maskUrl("/items?q=shoes")).toBe("/items?q=shoes")
  })
})

describe("redactText", () => {
  it.each([
    ["Authorization: Bearer abc.def.ghi", "abc.def"],
    ['{"authorization": "Basic dXNlcjpwYXNz"}', "dXNlcjpwYXNz"],
    ["Cookie: sid=1234; theme=dark", "1234"],
    ["GET http://localhost/api?token=supersecret 500", "supersecret"],
    ["password=hunter22 rejected", "hunter22"],
    ["jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.sig", "eyJzdWIi"],
  ])("hides what is private in %s", (text, secret) => {
    expect(redactText(text)).not.toContain(secret)
  })

  it("keeps ordinary errors readable", () => {
    const text = "TypeError: Cannot read properties of undefined (reading 'name') at app.ts:12"
    expect(redactText(text)).toBe(text)
  })
})

describe("bug reports", () => {
  const report = draftBugReport({
    title: "Login fails",
    steps: "1. Open http://localhost/login?token=abc123",
    errors: "Authorization: Bearer secretvalue123\n500",
    page: "http://localhost/login",
  })

  it("is redacted from the start", () => {
    expect(JSON.stringify(report)).not.toMatch(/abc123|secretvalue123/)
  })

  it("leaves out removed and empty fields, and redacts what was typed later", () => {
    const text = bugReportMarkdown({
      ...report,
      fields: { ...report.fields, expected: "password=hunter22" },
      removed: ["page"],
    })
    expect(text).toContain("## Steps to reproduce")
    expect(text).not.toContain("## Page")
    expect(text).not.toContain("## Code")
    expect(text).not.toContain("hunter22")
  })
})
