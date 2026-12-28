import { isCommandTool, isProtectedPath, isTerminalCommandTool } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { decisionShortcutKey, typingGuard } from "@/features/review/decisionShortcuts"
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

  it("ignores the letters of someone still typing when a request takes the box away", () => {
    const guard = typingGuard()
    expect(guard.stillTyping({ timeStamp: 100 })).toBe(false)
    guard.typed({ key: "e", timeStamp: 1_000 })
    expect(guard.stillTyping({ timeStamp: 1_600 })).toBe(true)
    expect(guard.stillTyping({ timeStamp: 2_400 })).toBe(true)
    expect(guard.stillTyping({ timeStamp: 3_400 })).toBe(false)
    guard.typed({ key: "e", timeStamp: 5_000 })
    guard.typed({ key: "Escape", timeStamp: 5_100 })
    expect(guard.stillTyping({ timeStamp: 5_200 })).toBe(false)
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
