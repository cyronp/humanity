import { type BranchPublication, NO_PROJECT_ID } from "@humanity/contracts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { dismissGuest, guestPanel, onGuestArrival } from "@/features/session/panel/guests"
import {
  closeTool,
  DEFAULT_SHELF,
  fitShelf,
  gitViews,
  parseGitView,
  openBeside,
  openTool,
  parseShelf,
  shelfMemory,
  shelfTools,
  toolsOf,
  shelfBadges,
  toggleTool,
} from "@/features/session/panel/shelf"
import { threadMemory } from "@/lib/threadMemory"
import { threadSignal } from "@/lib/threadSignal"

const publication = (patch: Partial<BranchPublication>): BranchPublication => ({
  forge: "github",
  branch: "feat/login",
  checkedOut: "feat/login",
  defaultBranch: "main",
  upstream: "origin/feat/login",
  ahead: 0,
  behind: 0,
  uncommitted: 0,
  ...patch,
})

describe("shelf", () => {
  it("reads what it stored, and falls back on anything else", () => {
    expect(parseShelf({ open: true, tool: "browser" })).toEqual({ open: true, tool: "browser" })
    expect(parseShelf({ open: "yes", tool: "terminal" })).toEqual(DEFAULT_SHELF)
    expect(parseShelf("not a shelf")).toEqual(DEFAULT_SHELF)
    expect(parseShelf(undefined)).toEqual(DEFAULT_SHELF)
  })

  it("opens a tool, switches between tools, and closes on the open one", () => {
    const opened = toggleTool(DEFAULT_SHELF, "git")
    expect(opened).toEqual({ open: true, tool: "git" })
    expect(toggleTool(opened, "browser")).toEqual({ open: true, tool: "browser" })
    expect(toggleTool(opened, "git")).toEqual({ open: false, tool: "git" })
  })

  it("remembers the Source control tab, and starts on Changes", () => {
    expect(parseGitView("commits")).toBe("commits")
    expect(parseGitView("pull-request")).toBe("pull-request")
    expect(parseGitView("overview")).toBe("changes")
    expect(parseGitView(undefined)).toBe("changes")
  })

  it("badges changed files, else commits waiting for a push", () => {
    expect(shelfBadges(undefined, publication({ uncommitted: 2 }))).toEqual({
      git: { count: 2, label: "2 changed" },
    })
    expect(shelfBadges(3, publication({ ahead: 2 }))).toEqual({
      git: { count: 3, label: "3 changed" },
    })
    expect(shelfBadges(0, publication({ ahead: 2 }))).toEqual({
      git: { count: 2, label: "2 to push" },
    })
    expect(shelfBadges(0, publication({ ahead: 0 }))).toEqual({})
    expect(shelfBadges(undefined, publication({ upstream: null, ahead: 4 }))).toEqual({})
  })
})

describe("two tools side by side", () => {
  it("opens a tool beside the one shown, and closes either", () => {
    const files = toggleTool(DEFAULT_SHELF, "files")
    const both = openBeside(files, "browser")
    expect(shelfTools(both)).toEqual(["files", "browser"])
    expect(openBeside(both, "files")).toBe(both)
    expect(shelfTools(toggleTool(both, "browser"))).toEqual(["files"])
    const left = toggleTool(both, "files")
    expect(left.open).toBe(true)
    expect(shelfTools(left)).toEqual(["browser"])
  })

  it("opening a tool keeps the split, and closing the shelf restores it from a maximize", () => {
    const both = { open: true, tool: "files" as const, split: "notes" as const, maximized: true }
    expect(openTool(both, "notes")).toBe(both)
    expect(openTool(both, "git")).toMatchObject({ tool: "git", split: "notes" })
    const single = { open: true, tool: "git" as const, maximized: true }
    expect(toggleTool(single, "git")).toEqual({ open: false, tool: "git" })
  })

  it("reads a stored split and maximize", () => {
    const both = { open: true, tool: "git", split: "browser", maximized: true }
    expect(parseShelf(both)).toEqual(both)
    expect(parseShelf({ open: true, tool: "git", split: "git" })).toEqual({
      open: true,
      tool: "git",
    })
  })
})

const storage = () => {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  }
}

describe("what each thread remembers", () => {
  beforeEach(() => void vi.stubGlobal("localStorage", storage()))
  afterEach(() => void vi.unstubAllGlobals())

  it("opens a tool in one thread and leaves the others as they were", () => {
    const shelves = shelfMemory(() => true)
    shelves.write("one", { open: true, tool: "browser" })
    expect(shelves.read("one")).toEqual({ open: true, tool: "browser" })
    expect(shelves.read("two")).toEqual(DEFAULT_SHELF)
    shelves.write("two", { open: true, tool: "git", split: "notes" })
    shelves.write("one", { open: false, tool: "browser" })
    expect(shelves.read("one")).toEqual(DEFAULT_SHELF)
    expect(shelves.read("two")).toEqual({ open: true, tool: "git", split: "notes" })
  })

  it("starts closed on a narrow window, whatever the thread had open", () => {
    shelfMemory(() => true).write("one", { open: true, tool: "files" })
    expect(shelfMemory(() => false).read("one")).toEqual({ open: false, tool: "files" })
  })

  it("remembers the Source control tab per thread", () => {
    gitViews.write("one", "commits")
    expect([gitViews.read("one"), gitViews.read("two")]).toEqual(["commits", "changes"])
  })

  it("keeps the latest 200 threads, and survives storage it cannot read", () => {
    const memory = threadMemory(
      "test.memory",
      (value) => (typeof value === "number" ? value : 0),
      (value) => value !== 0,
    )
    for (let index = 1; index <= 205; index++) memory.write(`thread-${index}`, index)
    memory.write("thread-6", 7)
    memory.write("thread-206", 206)
    expect([memory.read("thread-5"), memory.read("thread-6"), memory.read("thread-7")]).toEqual([
      0, 7, 0,
    ])
    localStorage.setItem("test.memory", "[1, 2]")
    expect(memory.read("0")).toBe(0)
    localStorage.setItem("test.memory", "{not json")
    expect(memory.read("thread-6")).toBe(0)
  })
})

describe("asking a thread's panel for something", () => {
  it("reaches that thread's listeners only, until they stop listening", () => {
    const signal = threadSignal<string>()
    const heard: Array<string> = []
    const stop = signal.listen("one", (value) => heard.push(`one ${value}`))
    signal.listen("two", (value) => heard.push(`two ${value}`))
    expect(signal.send("one", "a")).toBe(true)
    expect([signal.heard("one"), signal.heard("three"), signal.heard(undefined)]).toEqual([
      true,
      false,
      false,
    ])
    stop()
    expect(signal.send("one", "b")).toBe(false)
    expect(signal.send(undefined, "c")).toBe(false)
    expect(heard).toEqual(["one a"])
    const again = signal.listen("one", (value) => heard.push(`again ${value}`))
    stop()
    expect(signal.send("one", "d")).toBe(true)
    again()
    expect(heard).toEqual(["one a", "again d"])
  })
})

describe("the tools of a thread without a project", () => {
  const tools = toolsOf(NO_PROJECT_ID)

  it("leaves out source control", () => {
    expect(tools).toEqual(["files", "browser"])
    expect(toolsOf("p1")).toContain("git")
  })

  it("puts another tool where source control was", () => {
    expect(fitShelf(DEFAULT_SHELF, tools)).toEqual({ open: false, tool: "files" })
    expect(fitShelf({ open: true, tool: "git", split: "browser" }, tools)).toEqual({
      open: true,
      tool: "browser",
    })
    expect(fitShelf({ open: true, tool: "browser", split: "git" }, tools)).toEqual({
      open: true,
      tool: "browser",
    })
  })

  it("keeps a shelf that already fits as it is", () => {
    const shelf = { open: true, tool: "browser", split: "files" } as const
    expect(fitShelf(shelf, tools)).toBe(shelf)
    expect(fitShelf(DEFAULT_SHELF, toolsOf("p1"))).toBe(DEFAULT_SHELF)
  })
})

describe("tools that join the shelf", () => {
  it("remembers one that was open, and drops it once it cannot be shown", () => {
    const stored = { open: true, tool: "bug" } as const
    expect(parseShelf(stored)).toEqual(stored)
    expect(fitShelf(stored, [...toolsOf("p"), "bug"])).toBe(stored)
    expect(fitShelf(stored, toolsOf("p")).tool).toBe("files")
  })

  it("forgets a tool that no longer exists", () => {
    expect(parseShelf({ open: true, tool: "visual" })).toEqual({ open: true, tool: "git" })
    expect(parseShelf({ open: true, tool: "browser", split: "visual" })).toEqual({
      open: true,
      tool: "browser",
    })
  })

  it("closes one, and keeps what was beside it", () => {
    const both = { open: true, tool: "browser", split: "bug" } as const
    expect(closeTool(both, "bug")).toEqual({ open: true, tool: "browser" })
    expect(closeTool(both, "browser")).toEqual({ open: true, tool: "bug" })
    expect(closeTool({ open: true, tool: "notes" }, "notes").open).toBe(false)
    expect(closeTool(both, "notes")).toBe(both)
  })

  it("opens in a thread that comes on screen later, once", () => {
    const panel = guestPanel<{ readonly sessionId: string; readonly note?: string }>("bug")
    const heard = vi.fn()
    panel.show({ sessionId: "s-later" }, { beside: true })
    const stop = onGuestArrival("s-later", heard)
    expect(heard).toHaveBeenCalledExactlyOnceWith({ tool: "bug", beside: true })
    stop()
    onGuestArrival("s-later", heard)()
    expect(heard).toHaveBeenCalledTimes(1)
    dismissGuest("s-later", "bug")
  })
})
