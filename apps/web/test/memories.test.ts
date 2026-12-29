import { MANUAL_SOURCE, type Memory, ProjectId } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  groupMemories,
  matchesMemory,
  rivalsOf,
  rivalsOfDraft,
  statementFrom,
  titleFrom,
} from "../src/features/memory/memories.ts"

const memory = (id: string, more: Partial<Memory> = {}): Memory => ({
  id,
  projectId: ProjectId.make("p"),
  category: "convention",
  statement: `Statement ${id}`,
  rationale: "",
  state: "approved",
  pinned: false,
  supersededBy: null,
  providers: null,
  source: MANUAL_SOURCE,
  createdAt: "2026-01-01T12:00:00.000Z",
  updatedAt: "2026-01-01T12:00:00.000Z",
  ...more,
})

describe("a memory from a message", () => {
  it("is one line without the code", () => {
    expect(statementFrom("Use npm.\n\n```sh\nnpm ci\n```\nNever yarn.")).toBe(
      "Use npm. Never yarn.",
    )
  })

  it("is cut between words when it is too long", () => {
    const cut = statementFrom("word ".repeat(400))
    expect(cut.length).toBeLessThanOrEqual(600)
    expect(cut.endsWith("word…")).toBe(true)
  })

  it("takes its title from the first line that says something", () => {
    expect(titleFrom("\n\n## Keep SQLite\nBecause…")).toBe("Keep SQLite")
    expect(titleFrom("")).toBe("")
  })
})

describe("the list of memories", () => {
  it("groups by state and puts pinned ones first", () => {
    const groups = groupMemories([
      memory("a"),
      memory("b", { pinned: true }),
      memory("c", { state: "suggested" }),
      memory("d", { state: "disabled" }),
      memory("e", { state: "superseded" }),
    ])
    expect(groups.approved.map((each) => each.id)).toEqual(["b", "a"])
    expect(groups.suggested.map((each) => each.id)).toEqual(["c"])
    expect(groups.inactive.map((each) => each.id)).toEqual(["d", "e"])
  })

  it("finds words in the statement and in the category", () => {
    const one = memory("a", { statement: "Use npm for everything" })
    expect(matchesMemory(one, "npm convention")).toBe(true)
    expect(matchesMemory(one, "npm yarn")).toBe(false)
  })
})

describe("conflicts", () => {
  const always = memory("a", { statement: "Always use tabs for indentation" })

  it("are found from either side", () => {
    const other = memory("b")
    const conflicts = [{ kind: "duplicate" as const, memoryId: "a", otherId: "b" }]
    expect(rivalsOf(always, [always, other], conflicts)[0]?.memory.id).toBe("b")
    expect(rivalsOf(other, [always, other], conflicts)[0]?.memory.id).toBe("a")
    expect(rivalsOf(memory("c"), [always, other], conflicts)).toEqual([])
  })

  it("warn about a draft that repeats an approved memory of the same project", () => {
    const draft = { statement: always.statement, projectId: "p", id: undefined }
    expect(rivalsOfDraft(draft, [always]).map((each) => each.kind)).toEqual(["duplicate"])
    expect(rivalsOfDraft({ ...draft, id: "a" }, [always])).toEqual([])
    expect(rivalsOfDraft({ ...draft, projectId: "q" }, [always])).toEqual([])
    expect(rivalsOfDraft(draft, [{ ...always, state: "disabled" }])).toEqual([])
  })
})
