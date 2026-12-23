import { describe, expect, it } from "vitest"
import {
  DEFAULT_SENSITIVE_PATHS,
  relativeToFolder,
  sensitiveMatcher,
  sensitivePathNamed,
} from "../src/index.ts"

describe("sensitiveMatcher", () => {
  const matches = sensitiveMatcher(DEFAULT_SENSITIVE_PATHS)

  it("matches secret files at any depth", () => {
    expect(matches(".env")).toBe(true)
    expect(matches("apps/server/.env.local")).toBe(true)
    expect(matches("certs/server.pem")).toBe(true)
    expect(matches("deploy/id_ed25519")).toBe(true)
  })

  it("leaves examples and ordinary files alone", () => {
    expect(matches(".env.example")).toBe(false)
    expect(matches("src/env.ts")).toBe(false)
    expect(matches("README.md")).toBe(false)
    expect(matches("keys.ts")).toBe(false)
  })

  it("matches everything under a folder pattern but not a file of that name", () => {
    expect(matches("secrets/prod.json")).toBe(true)
    expect(matches("config/secrets/db.yml")).toBe(true)
    expect(matches("secrets")).toBe(false)
    expect(matches("secrets/")).toBe(true)
  })

  it("anchors patterns with a slash to the folder's root", () => {
    const anchored = sensitiveMatcher(["config/prod/*.yml", "**/private/**"])
    expect(anchored("config/prod/db.yml")).toBe(true)
    expect(anchored("other/config/prod/db.yml")).toBe(false)
    expect(anchored("a/b/private/c.txt")).toBe(true)
  })

  it("lets the last matching pattern win", () => {
    const ordered = sensitiveMatcher(["*.json", "!package.json", "package.json"])
    expect(ordered("package.json")).toBe(true)
    expect(sensitiveMatcher(["*.json", "!package.json"])("package.json")).toBe(false)
  })

  it("ignores case and Windows separators", () => {
    expect(matches("Apps\\Server\\.ENV")).toBe(true)
  })
})

describe("relativeToFolder", () => {
  it("strips the folder from absolute paths inside it", () => {
    expect(relativeToFolder("/repo/src/.env", "/repo")).toBe("src/.env")
    expect(relativeToFolder("C:\\Repo\\.env", "c:/repo/")).toBe(".env")
    expect(relativeToFolder("./src/a.ts", "/repo")).toBe("src/a.ts")
    expect(relativeToFolder("/elsewhere/.env", "/repo")).toBe("/elsewhere/.env")
  })
})

describe("sensitivePathNamed", () => {
  const named = (tool: string, input: unknown) =>
    sensitivePathNamed(DEFAULT_SENSITIVE_PATHS, tool, input, "/repo")

  it("finds the file a read or an edit names", () => {
    expect(named("Read", { file_path: "/repo/.env" })).toBe(".env")
    expect(named("Grep", { pattern: "KEY", path: "secrets/" })).toBe("secrets/")
    expect(named("Grep", { pattern: "KEY", path: "/repo/config/secrets" })).toBe("config/secrets")
    expect(named("Edit", { file_path: "/repo/src/a.ts" })).toBeUndefined()
  })

  it("finds a sensitive file a command names", () => {
    expect(named("Bash", { command: "cat .env | grep TOKEN" })).toBe(".env")
    expect(named("Bash", { command: "source ./apps/web/.env.local" })).toBe("apps/web/.env.local")
    expect(named("Bash", { command: "npm test -- --env=.env.example" })).toBeUndefined()
    expect(named("Bash", { command: "ls -la" })).toBeUndefined()
  })

  it("finds it in a command of any shell tool", () => {
    expect(named("PowerShell", { command: "Get-Content .env" })).toBe(".env")
    expect(named("Monitor", { command: "tail -f .env.local" })).toBe(".env.local")
  })

  it("finds a Windows spelling of the same file", () => {
    expect(named("Read", { file_path: "/repo/.env." })).toBe(".env.")
    expect(named("Read", { file_path: "/repo/.env::$DATA" })).toBe(".env::$DATA")
  })

  it("finds every path of a patch", () => {
    expect(
      named("ApplyPatch", { changes: [{ path: "a.ts" }, { path: "b.ts", movePath: ".env" }] }),
    ).toBe(".env")
  })

  it("asks about nothing when the list is empty", () => {
    expect(sensitivePathNamed([], "Read", { file_path: ".env" }, "/repo")).toBeUndefined()
  })
})
