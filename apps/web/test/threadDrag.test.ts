import { SessionId } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { type DraggedThread, dropChanges, hasChanges } from "@/features/sidebar/threadDrag"

const dragged = (overrides: Partial<DraggedThread> = {}): DraggedThread => ({
  sessionId: SessionId.make("s1"),
  groupId: null,
  pinned: false,
  archived: false,
  ...overrides,
})

describe("dropChanges", () => {
  it("moves a thread into a group, where it then shows", () => {
    expect(
      dropChanges(dragged({ groupId: "a", pinned: true }), { kind: "group", groupId: "b" }),
    ).toEqual({ groupId: "b", pinned: false })
    expect(dropChanges(dragged({ archived: true }), { kind: "group", groupId: "b" })).toEqual({
      groupId: "b",
      archived: false,
    })
  })

  it("takes a thread out of its group", () => {
    expect(dropChanges(dragged({ groupId: "a" }), { kind: "ungrouped" })).toEqual({
      groupId: null,
    })
  })

  it("pins and archives", () => {
    expect(dropChanges(dragged({ groupId: "a" }), { kind: "pinned" })).toEqual({ pinned: true })
    expect(dropChanges(dragged(), { kind: "archived" })).toEqual({ archived: true })
  })

  it("refuses a drop that changes nothing", () => {
    expect(
      hasChanges(dropChanges(dragged({ groupId: "a" }), { kind: "group", groupId: "a" })),
    ).toBe(false)
    expect(hasChanges(dropChanges(dragged(), { kind: "ungrouped" }))).toBe(false)
    expect(hasChanges(dropChanges(dragged({ pinned: true }), { kind: "pinned" }))).toBe(false)
  })
})
