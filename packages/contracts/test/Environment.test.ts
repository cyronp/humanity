import { describe, expect, it } from "vitest"
import { envNameProblem, formatDotenv, parseDotenv } from "../src/index.ts"

describe("project environment files", () => {
  it("reads what it writes, quoting what needs it", () => {
    const variables = [
      { name: "PLAIN", value: "abc-123" },
      { name: "SPACES", value: "two words # not a comment" },
      { name: "TRICKY", value: 'a "quote", a \\ backslash\nand a new line' },
      { name: "EMPTY", value: "" },
    ]
    expect(parseDotenv(formatDotenv(variables))).toEqual(variables)
  })

  it("reads a hand-written file", () => {
    expect(
      parseDotenv("# comment\nexport A=1\nB = 'two'\nC=three # trailing\n\nnot a line\nA=again\n"),
    ).toEqual([
      { name: "A", value: "again" },
      { name: "B", value: "two" },
      { name: "C", value: "three" },
    ])
  })

  it("refuses names that are not variables or belong to Humanity", () => {
    expect(envNameProblem("API_KEY")).toBeUndefined()
    expect(envNameProblem("1ABC")).toBeDefined()
    expect(envNameProblem("HUMANITY_HOME")).toBeDefined()
    expect(envNameProblem("claude_config_dir")).toBeDefined()
  })
})
