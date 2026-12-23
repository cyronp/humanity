import { describe, expect, it } from "vitest"
import { trimCharacters, trimTrailing, windowsPath } from "../src/text.ts"

describe("trimTrailing", () => {
  it("drops any of the characters from the end only", () => {
    expect(trimTrailing("--a-b--", "-")).toBe("--a-b")
    expect(trimTrailing("a.ts!?)", ".,;:!?)")).toBe("a.ts")
    expect(trimTrailing("///", "/")).toBe("")
    expect(trimTrailing("abc", "")).toBe("abc")
  })

  it("runs in linear time on a long run that does not reach the end", () => {
    const started = performance.now()
    expect(trimTrailing(`${"-".repeat(200_000)}x`, "-")).toHaveLength(200_001)
    expect(performance.now() - started).toBeLessThan(500)
  })
})

describe("trimCharacters", () => {
  it("drops any of the characters from both ends", () => {
    expect(trimCharacters("--a-b--", "-")).toBe("a-b")
    expect(trimCharacters("\\/root/\\", "\\/")).toBe("root")
    expect(trimCharacters("----", "-")).toBe("")
  })

  it("runs in linear time on long runs at both ends", () => {
    const started = performance.now()
    const run = "-".repeat(200_000)
    expect(trimCharacters(`${run}x${run}`, "-")).toBe("x")
    expect(performance.now() - started).toBeLessThan(500)
  })
})

describe("windowsPath", () => {
  it("names the file Windows would open", () => {
    expect(windowsPath(".git./hooks/pre-commit")).toBe(".git/hooks/pre-commit")
    expect(windowsPath(".mcp.json. .")).toBe(".mcp.json")
    expect(windowsPath("a\\.git \\config::$DATA")).toBe("a/.git/config")
  })

  it("leaves drives, parents and ordinary names alone", () => {
    for (const path of ["C:/repo/a.ts", "../a/./b.ts", "/repo/.gitignore", ""]) {
      expect(windowsPath(path), path).toBe(path)
    }
  })
})
