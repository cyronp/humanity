import { type Bookmark, ProjectId, SessionId } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  bookmarksByMessage,
  KEEP_LIMITS,
  ruleFrom,
  selectedIn,
  titleFrom,
} from "../src/features/keep/keeping.ts"
import { ruleTargets, withRule } from "../src/features/keep/rules.ts"

const bookmark: Bookmark = {
  id: "b",
  sessionId: SessionId.make("s"),
  kind: "message",
  targetId: "m",
  messageId: "m",
  title: "Later",
  note: "",
  projectId: ProjectId.make("p"),
  threadTitle: "Thread",
  available: true,
  createdAt: "2026-01-01T12:00:00.000Z",
}

it("shows a bookmark under its message only", () => {
  const found = bookmarksByMessage([bookmark, { ...bookmark, id: "c", kind: "decision" }])
  expect(found.get("m")).toEqual([bookmark])
  expect(found.size).toBe(1)
})

describe("what a card starts with", () => {
  it("is the selected part of the message, whatever its line breaks", () => {
    expect(selectedIn("Use npm\nfor every script.", "npm for every")).toBe("npm for every")
  })

  it("is the whole message when the selection is somewhere else", () => {
    expect(selectedIn("Use npm.", "yarn")).toBe("Use npm.")
    expect(selectedIn("Use npm.", " ")).toBe("Use npm.")
  })

  it("is one line without code, cut at a word", () => {
    expect(ruleFrom("Use npm.\n\n```sh\nnpm ci\n```\nNever yarn.")).toBe("Use npm. Never yarn.")
    const cut = ruleFrom("word ".repeat(400))
    expect(cut.length).toBeLessThanOrEqual(KEEP_LIMITS.rule)
    expect(cut.endsWith("word…")).toBe(true)
  })

  it("names a bookmark after the first line", () => {
    expect(titleFrom("\n\n## Keep SQLite\nBecause…")).toBe("Keep SQLite")
    expect(titleFrom("")).toBe("")
  })
})

describe("the files a rule goes to", () => {
  it("are the ones the project has", () => {
    expect(ruleTargets({ agents: "a", claude: "b" }, "codex")).toEqual(["AGENTS.md", "CLAUDE.md"])
    expect(ruleTargets({ agents: null, claude: "" }, "codex")).toEqual(["CLAUDE.md"])
    expect(ruleTargets({ agents: "a", claude: null }, "claude-code")).toEqual(["AGENTS.md"])
  })

  it("leave out a CLAUDE.md that only brings in AGENTS.md", () => {
    expect(ruleTargets({ agents: "a", claude: "# App\n\n@AGENTS.md\n" }, "claude-code")).toEqual([
      "AGENTS.md",
    ])
    expect(ruleTargets({ agents: null, claude: "@AGENTS.md" }, "claude-code")).toEqual([
      "CLAUDE.md",
    ])
  })

  it("start with the one this thread's agent reads", () => {
    expect(ruleTargets({ agents: null, claude: null }, "claude-code")).toEqual(["CLAUDE.md"])
    expect(ruleTargets({ agents: null, claude: null }, "kiro")).toEqual(["AGENTS.md"])
  })
})

describe("a file with a new rule", () => {
  it("gets a section for it at the end, and keeps the rest", () => {
    expect(withRule("", "Use npm")).toBe("## Rules to keep\n\n- Use npm\n")
    expect(withRule("# App\n\nText.\n", "Use  npm\nalways")).toBe(
      "# App\n\nText.\n\n## Rules to keep\n\n- Use npm always\n",
    )
  })

  it("puts the next one after the last, before what follows", () => {
    const first = "# App\n\n## Rules to keep\n\n- One\n\n## Map\n\n- src\n"
    expect(withRule(first, "Two")).toBe(
      "# App\n\n## Rules to keep\n\n- One\n- Two\n\n## Map\n\n- src\n",
    )
    expect(withRule(withRule("", "One"), "Two")).toBe("## Rules to keep\n\n- One\n- Two\n")
    expect(withRule("## Rules to keep\n", "One")).toBe("## Rules to keep\n\n- One\n")
  })

  it("stays as it was when it has the rule", () => {
    expect(withRule("- Use npm\n", "Use npm ")).toBe("- Use npm\n")
  })

  it("keeps Windows line ends", () => {
    expect(withRule("# App\r\n", "Use npm")).toBe(
      "# App\r\n\r\n## Rules to keep\r\n\r\n- Use npm\r\n",
    )
  })
})
