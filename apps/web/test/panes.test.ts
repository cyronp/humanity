import { describe, expect, it } from "vitest"
import {
  aloneSearch,
  besideAloneSearch,
  keepingBeside,
  nextSlots,
  openedBeside,
  parseThreadSearch,
  settledSearch,
  shareOf,
  swappedSearch,
  threadsOf,
  type ThreadSearch,
} from "@/features/panes/panes"

const slotsOf = (...steps: ReadonlyArray<ReadonlyArray<string>>) =>
  steps.reduce<ReturnType<typeof nextSlots>>((slots, threads) => nextSlots(slots, threads), [])

describe("two threads side by side", () => {
  it("reads only what it knows from the address", () => {
    expect(
      parseThreadSearch({
        beside: "b",
        side: "left",
        message: "m1",
        file: 3,
        besideMessage: null,
        other: "x",
      }),
    ).toEqual({ beside: "b", side: "left", message: "m1" })
    expect(parseThreadSearch({ beside: "b", side: "right" })).toEqual({ beside: "b" })
    expect(parseThreadSearch({})).toEqual({})
  })

  it("opens a thread on the right, and lists both from left to right", () => {
    const search = openedBeside({ message: "m1" }, "b")
    expect(threadsOf("a", search, ["a"])).toEqual(["a", "b"])
    expect(search.message).toBe("m1")
    expect(threadsOf("a", {}, ["a"])).toEqual(["a"])
  })

  it("puts another thread in the side that is not in use", () => {
    expect(threadsOf("a", openedBeside({ beside: "b" }, "c"), ["a", "b"])).toEqual(["a", "c"])
    expect(threadsOf("b", openedBeside({ beside: "a", side: "left" }, "c"), ["a", "b"])).toEqual([
      "c",
      "b",
    ])
  })

  it("moves to the other side without moving either thread", () => {
    const first: ThreadSearch = { beside: "b", message: "m1", besideMessage: "m2" }
    const second = swappedSearch("a", first)
    expect(threadsOf("b", second, ["a", "b"])).toEqual(["a", "b"])
    expect(second).toMatchObject({ beside: "a", side: "left", message: "m2", besideMessage: "m1" })
    const third = swappedSearch("b", second)
    expect(threadsOf("a", third, ["a", "b"])).toEqual(["a", "b"])
    expect(third).toMatchObject({ beside: "b", side: undefined, message: "m1" })
  })

  it("keeps the thread beside when another one is opened, unless the link says otherwise", () => {
    const current: ThreadSearch = {
      beside: "b",
      side: "left",
      message: "m1",
      besideMessage: "m2",
      file: "a.ts",
    }
    expect(keepingBeside(current, { message: "m3" })).toEqual({
      message: "m3",
      beside: "b",
      side: "left",
      besideMessage: "m2",
    })
    expect(keepingBeside(current, aloneSearch(current)).beside).toBeUndefined()
    expect(keepingBeside(current, openedBeside(current, "c")).beside).toBe("c")
    expect(keepingBeside({ message: "m1" }, {})).toEqual({})
  })

  it("goes to the other side when the thread that is already there is opened", () => {
    const clicked = keepingBeside({ beside: "b", besideMessage: "m2" }, { file: "a.ts" })
    const threads = threadsOf("b", clicked, ["a", "b"])
    expect(threads).toEqual(["a", "b"])
    expect(settledSearch("b", clicked, threads)).toEqual({
      file: "a.ts",
      message: "m2",
      beside: "a",
      side: "left",
      besideMessage: undefined,
    })
  })

  it("shows one thread for an address that names the same one twice", () => {
    expect(threadsOf("a", { beside: "a" }, [])).toEqual(["a"])
    expect(threadsOf("a", { beside: "a" }, ["a"])).toEqual(["a"])
    expect(threadsOf("a", { beside: "a" }, ["b", "c"])).toEqual(["a"])
    expect(settledSearch("a", { beside: "a" }, ["a"]).beside).toBeUndefined()
  })

  it("closes either side", () => {
    const search: ThreadSearch = { beside: "b", side: "left", message: "m1", besideMessage: "m2" }
    expect(aloneSearch(search)).toMatchObject({ message: "m1", beside: undefined, side: undefined })
    expect(besideAloneSearch(search)).toMatchObject({ message: "m2", beside: undefined })
  })

  it("keeps each side's place while the other opens, changes or closes", () => {
    const [first] = slotsOf(["a"])
    const both = slotsOf(["a"], ["a", "b"])
    expect(both.map(({ thread }) => thread)).toEqual(["a", "b"])
    expect(both[0]).toEqual(first)
    const changed = nextSlots(both, ["a", "c"])
    expect(changed.map(({ key }) => key)).toEqual(both.map(({ key }) => key))
    const closed = nextSlots(both, ["b"])
    expect(closed).toEqual([both[1]])
    const again = nextSlots(closed, ["b", "c"])
    expect(again[0]).toEqual(both[1])
    expect(new Set(again.map(({ key }) => key)).size).toBe(2)
    expect(again[1]?.key).toBeGreaterThan(again[0]?.key ?? 0)
  })

  it("changes nothing when the threads are the same", () => {
    const both = slotsOf(["a", "b"])
    expect(nextSlots(both, ["a", "b"])).toBe(both)
  })

  it("splits the room in half until it is told otherwise", () => {
    expect(shareOf(null)).toBe(0.5)
    expect(shareOf(0.3)).toBe(0.3)
    expect(shareOf(640)).toBe(0.5)
    expect(shareOf(0)).toBe(0.5)
  })
})
