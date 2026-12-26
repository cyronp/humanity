import { describe, expect, it } from "vitest"
import { parseStep } from "@/features/onboarding/onboarding"
import {
  clonePick,
  computerRows,
  folderSearch,
  isRepositoryUrl,
  localPick,
  togglePick,
} from "@/features/onboarding/picks"
import { signInShell, signInStopped } from "@/features/providers/accounts/useSignIn"

const recent = [{ name: "billing", path: "~/code/billing", usedAt: "2026-12-01T00:00:00.000Z" }]

const names = (rows: ReturnType<typeof computerRows>) =>
  rows.map((row) => (row.kind === "pick" ? row.pick.key : `${row.path}>`))

describe("onboarding steps", () => {
  it("parses only known steps", () => {
    expect(parseStep("projects")).toBe("projects")
    expect(parseStep("welcome")).toBeUndefined()
    expect(parseStep(3)).toBeUndefined()
  })
})

describe("picking projects", () => {
  it("browses the home folder only when there are no recent folders", () => {
    expect(folderSearch("", false)).toBeUndefined()
    expect(folderSearch("", true)).toEqual({ folder: "~/", prefix: "" })
    expect(folderSearch("bill", false)).toEqual({ folder: "~/", prefix: "bill" })
    expect(folderSearch("~/code/b", false)).toEqual({ folder: "~/code/", prefix: "b" })
    expect(folderSearch("acme/billing", false)).toBeUndefined()
  })

  it("lists a recent folder once, before the folders it finds", () => {
    const query = { folder: "~/code/", prefix: "b" }
    const entries = [
      { name: "billing", isRepository: true },
      { name: "books", isRepository: false },
    ]
    expect(names(computerRows("~/code/b", recent, query, entries))).toEqual([
      "~/code/billing",
      "~/code/books/>",
    ])
  })

  it("offers the typed folder itself when nothing else matches it", () => {
    const query = { folder: "~/work/", prefix: "api" }
    expect(names(computerRows("~/work/api", [], query, []))).toEqual(["~/work/api"])
    expect(names(computerRows("C:\\", [], undefined, []))).toEqual([])
  })

  it("picks and unpicks", () => {
    const local = localPick("~/work/api/")
    const remote = clonePick({ provider: "github", fullName: "Acme/api" }, "Private")
    expect(local.name).toBe("api")
    expect(togglePick(togglePick([], local), remote)).toEqual([local, remote])
    expect(togglePick([local, remote], local)).toEqual([remote])
  })

  it("knows a repository link from a path", () => {
    expect(isRepositoryUrl("https://github.com/acme/api")).toBe(true)
    expect(isRepositoryUrl("git@gitlab.com:acme/api.git")).toBe(true)
    expect(isRepositoryUrl("~/code/github.com/api")).toBe(false)
  })
})

describe("signing in from the setup", () => {
  it("uses PowerShell only for a command written for it", () => {
    const shells = [
      { id: "cmd", name: "Command Prompt", path: "cmd.exe" },
      { id: "pwsh", name: "PowerShell", path: "pwsh.exe" },
    ]
    expect(signInShell(shells, true)).toBe("pwsh")
    expect(signInShell(shells, false)).toBeNull()
    expect(signInShell([], true)).toBeNull()
  })

  it("notices a sign-in that ended without finishing", () => {
    expect(signInStopped(undefined)).toBe(false)
    expect(signInStopped({ state: "running", busy: true, lastExitCode: null })).toBe(false)
    expect(signInStopped({ state: "running", busy: false, lastExitCode: 0 })).toBe(false)
    expect(signInStopped({ state: "running", busy: false, lastExitCode: 1 })).toBe(true)
    expect(signInStopped({ state: "exited", busy: null, lastExitCode: null })).toBe(true)
  })
})
