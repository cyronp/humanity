import { describe, expect, it } from "vitest"
import { addPageError, MAX_PAGE_ERRORS, pageErrorsMessage, type PageError } from "../src/index.ts"

const error = (message: string, line = 3): PageError => ({
  message,
  source: "http://localhost:5173/src/main.ts",
  line,
})

describe("page errors", () => {
  it("keeps the newest errors only", () => {
    let errors: ReadonlyArray<PageError> = []
    for (let index = 0; index < MAX_PAGE_ERRORS + 5; index++) {
      errors = addPageError(errors, error(`error ${index}`))
    }
    expect(errors).toHaveLength(MAX_PAGE_ERRORS)
    expect(errors[0]?.message).toBe("error 5")
  })

  it("puts the errors in a fence their backticks cannot close", () => {
    const message = pageErrorsMessage("http://localhost:5173/", [
      error("Uncaught TypeError: x is undefined"),
      error("```nested```", 0),
    ])
    expect(message).toBe(
      [
        "The page at http://localhost:5173/ logged 2 errors in its console:",
        "````text",
        "Uncaught TypeError: x is undefined (http://localhost:5173/src/main.ts:3)",
        "```nested``` (http://localhost:5173/src/main.ts)",
        "````",
      ].join("\n"),
    )
  })
})
