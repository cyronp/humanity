import { describe, expect, it } from "vitest"
import {
  failedCommandMessage,
  hiddenCharacterIn,
  terminalLabel,
  terminalSelectionMessage,
} from "../src/domain/Terminal.ts"

describe("terminalLabel", () => {
  it("names a terminal by its title, else its folder, else its number", () => {
    expect(terminalLabel({ title: "dev server", cwd: "C:\\repo", ordinal: 1 })).toBe("dev server")
    expect(terminalLabel({ title: null, cwd: "/home/me/repo/", ordinal: 2 })).toBe("repo")
    expect(terminalLabel({ title: null, cwd: "C:\\Users\\me\\repo\\\\", ordinal: 3 })).toBe("repo")
    expect(terminalLabel({ title: " ", cwd: "/", ordinal: 4 })).toBe("Terminal 4")
  })

  it("runs in linear time on a folder of many slashes", () => {
    const started = performance.now()
    terminalLabel({
      title: null,
      cwd: `a${"/".repeat(200_000)}b${"/".repeat(200_000)}`,
      ordinal: 1,
    })
    expect(performance.now() - started).toBeLessThan(500)
  })
})

describe("terminal text for the chat", () => {
  it("fences a failed command past the backticks of its output", () => {
    const message = failedCommandMessage({
      command: "npm test",
      exitCode: 1,
      cwd: "/repo",
      output: "expected ```a``` to equal b",
      truncated: true,
    })
    expect(message).toBe(
      [
        "This command failed with exit code 1 in /repo:",
        "",
        "````console",
        "$ npm test",
        "…",
        "expected ```a``` to equal b",
        "````",
      ].join("\n"),
    )
  })

  it("quotes a selection under the terminal's name", () => {
    expect(terminalSelectionMessage("error TS2322\n\n", "dev")).toBe(
      "From terminal dev:\n\n```console\nerror TS2322\n```",
    )
  })

  it("finds control and invisible characters but not a newline", () => {
    expect(hiddenCharacterIn("npm test\nnpm run lint")).toBeUndefined()
    expect(hiddenCharacterIn("rm -rf \u202e/")).toBe("U+202E")
    expect(hiddenCharacterIn("echo \x1b[2J")).toBe("U+001B")
  })
})
