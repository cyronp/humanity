import { isCommandTool, isProtectedPath, isTerminalCommandTool } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { decisionShortcutKey } from "@/features/review/decisionShortcuts"
import {
  clearSessionDrafts,
  EMPTY_COMPOSER_DRAFT,
  isEmptyComposerDraft,
  readComposerDraft,
  writeComposerDraft,
} from "@/features/session/drafts"

describe("per-thread drafts", () => {
  it("keeps a thread's unsent message apart from another thread's", () => {
    writeComposerDraft("thread-a", {
      text: "half a thought",
      chosen: ["src/a.ts"],
      attachments: [],
      blocks: [],
    })
    expect(readComposerDraft("thread-a").text).toBe("half a thought")
    expect(readComposerDraft("thread-b")).toEqual(EMPTY_COMPOSER_DRAFT)
  })

  it("forgets every draft of a deleted thread", () => {
    writeComposerDraft("thread-c", {
      text: "",
      chosen: [],
      attachments: [{ id: "1", name: "shot.png", size: 3, kind: "image", data: "AAAA" }],
      blocks: [],
    })
    expect(isEmptyComposerDraft(readComposerDraft("thread-c"))).toBe(false)
    clearSessionDrafts("thread-c")
    expect(isEmptyComposerDraft(readComposerDraft("thread-c"))).toBe(true)
  })
})

describe("decision shortcuts", () => {
  it("maps a, d and c to allow, deny and comment", () => {
    expect(decisionShortcutKey("a")).toBe("allow")
    expect(decisionShortcutKey("d")).toBe("deny")
    expect(decisionShortcutKey("c")).toBe("comment")
    expect(decisionShortcutKey("x")).toBeUndefined()
  })
})

describe("permission identities", () => {
  it("names the agent's terminal commands apart from Bash", () => {
    expect(isTerminalCommandTool("TerminalSend")).toBe(true)
    expect(isTerminalCommandTool("Bash")).toBe(false)
    expect(isCommandTool("TerminalClose")).toBe(true)
    expect(isCommandTool("Bash")).toBe(true)
  })

  it("marks the files that make things run as protected", () => {
    expect(isProtectedPath(".mcp.json")).toBe(true)
    expect(isProtectedPath(".husky/pre-commit")).toBe(true)
    expect(isProtectedPath("src/app.ts")).toBe(false)
  })
})
