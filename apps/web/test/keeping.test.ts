import {
  type ArchitectureDecision,
  type Bookmark,
  MANUAL_SOURCE,
  type Memory,
  ProjectId,
  SessionId,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  agentsLabel,
  keptByMessage,
  keptFrom,
  NOTHING_SAVED,
  selectedIn,
} from "../src/features/keep/keeping.ts"

const from = (messageId: string | null) => ({ ...MANUAL_SOURCE, messageId })
const AT = "2026-01-01T12:00:00.000Z"

const memory = (id: string, state: Memory["state"], messageId: string | null = "m"): Memory => ({
  id,
  projectId: ProjectId.make("p"),
  category: "convention",
  statement: id,
  rationale: "",
  state,
  pinned: false,
  supersededBy: null,
  providers: null,
  source: from(messageId),
  createdAt: AT,
  updatedAt: AT,
})

const decision = (memoryId: string | null, messageId: string | null): ArchitectureDecision => ({
  id: "d",
  projectId: ProjectId.make("p"),
  title: "Keep data in SQLite",
  rationale: "",
  decidedAt: AT,
  supersededBy: null,
  memoryId,
  source: from(messageId),
  updatedAt: AT,
})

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
  createdAt: AT,
}

describe("what was kept from a message", () => {
  it("shows under it, once for a decision that new threads are told", () => {
    const kept = keptByMessage({
      memories: [
        memory("waiting", "suggested"),
        memory("rule", "approved"),
        memory("linked", "approved"),
        memory("off", "disabled"),
        memory("elsewhere", "approved", null),
      ],
      decisions: [decision("linked", "m")],
      bookmarks: [bookmark],
    })
    expect(kept.get("m")?.map((each) => each.kind)).toEqual([
      "suggested",
      "rule",
      "decision",
      "bookmark",
    ])
    expect(kept.size).toBe(1)
  })
})

describe("an agent's suggestion", () => {
  const saved = (state: Memory["state"]) => ({
    ...NOTHING_SAVED,
    memories: [memory("x", state, null)],
  })

  it("waits, then shows what became of it", () => {
    expect(keptFrom("x", saved("suggested"))?.kind).toBe("suggested")
    expect(keptFrom("x", saved("approved"))?.kind).toBe("rule")
    expect(keptFrom("x", { ...saved("disabled"), decisions: [decision("x", null)] })?.kind).toBe(
      "decision",
    )
  })

  it("is gone once it was turned down", () => {
    expect(keptFrom("x", NOTHING_SAVED)).toBeUndefined()
    expect(keptFrom("x", saved("disabled"))).toBeUndefined()
  })
})

describe("what a card starts with", () => {
  it("is the selected part of the message, whatever its line breaks", () => {
    expect(selectedIn("Use npm\nfor every script.", "npm for every")).toBe("npm for every")
  })

  it("is the whole message when the selection is somewhere else", () => {
    expect(selectedIn("Use npm.", "yarn")).toBe("Use npm.")
    expect(selectedIn("Use npm.", " ")).toBe("Use npm.")
  })
})

it("names the agents an entry is for", () => {
  const all = ["claude-code", "codex", "kiro"] as const
  expect(agentsLabel(new Set(all), all)).toBe("every agent")
  expect(agentsLabel(new Set(["codex"]), all)).toBe("Codex")
  expect(agentsLabel(new Set(["claude-code", "codex"]), all)).toBe("Claude Code and Codex")
  expect(agentsLabel(new Set(), all)).toBe("no agent")
})
