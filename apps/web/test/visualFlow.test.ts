import { type Capture, SessionId, type VisualStep } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  adjustmentMessage,
  onServer,
  type PageDriver,
  pathOf,
  recordClicks,
  runFlow,
  startRecording,
} from "../src/features/visual/flow.ts"
import { changedShare, errorsIn, pairsOf } from "../src/features/visual/pairs.ts"
import type { FoundElement } from "../src/features/visual/scripts.ts"

const ONE: FoundElement = { count: 1, visible: true, covered: false, text: "Save  changes" }

const driver = (more: Partial<PageDriver> = {}) => {
  const did: Array<string> = []
  const page: PageDriver = {
    open: (path) => {
      did.push(`open ${path}`)
      return Promise.resolve(undefined)
    },
    find: () => Promise.resolve(ONE),
    click: (selector) => {
      did.push(`click ${selector}`)
      return Promise.resolve(true)
    },
    measure: () => Promise.resolve([]),
    settle: () => Promise.resolve(),
    ...more,
  }
  return { did, page }
}

const run = (
  steps: ReadonlyArray<VisualStep>,
  page: PageDriver,
  { allow = true, cancelled = (): boolean => false } = {},
) => runFlow(steps, page, { allow: () => Promise.resolve(allow), cancelled })

const click = (sideEffect = false): VisualStep => ({
  _tag: "Click",
  selector: "#save",
  label: "Save",
  sideEffect,
})

describe("runFlow", () => {
  it("plays the steps in order", async () => {
    const { did, page } = driver()
    const result = await run(
      [
        { _tag: "Navigate", path: "/reports" },
        click(),
        { _tag: "Text", selector: "h1", text: "Save changes" },
        { _tag: "Visible", selector: "h1", label: "" },
      ],
      page,
    )
    expect(result.outcome).toBe("passed")
    expect(did).toEqual(["open /reports", "click #save"])
  })

  it("stops at a target that is not clear, instead of guessing", async () => {
    const { did, page } = driver({ find: () => Promise.resolve({ ...ONE, count: 2 }) })
    const result = await run([click()], page)
    expect(result).toMatchObject({ outcome: "stopped", step: 0 })
    expect(did).toEqual([])
  })

  it("fails on a target that is gone, hidden or covered", async () => {
    for (const found of [
      { ...ONE, count: 0 },
      { ...ONE, visible: false },
      { ...ONE, covered: true },
    ]) {
      const { did, page } = driver({ find: () => Promise.resolve(found) })
      expect((await run([click()], page)).outcome).toBe("failed")
      expect(did).toEqual([])
    }
  })

  it("does not click what may change something unless allowed", async () => {
    const { did, page } = driver()
    expect((await run([click(true)], page, { allow: false })).outcome).toBe("stopped")
    expect(did).toEqual([])
    expect((await run([click(true)], page)).outcome).toBe("passed")
  })

  it("reports the elements that overlap", async () => {
    const boxes = [
      { selector: "#a", x: 0, y: 0, width: 20, height: 20 },
      { selector: "#b", x: 10, y: 10, width: 20, height: 20 },
    ]
    const step: VisualStep = { _tag: "NoOverlap", selectors: ["#a", "#b"], label: "" }
    const { page } = driver({ measure: () => Promise.resolve(boxes) })
    expect(await run([step], page)).toMatchObject({
      outcome: "failed",
      detail: "#a and #b overlap by 100 square pixels.",
    })
    const gone = driver({ measure: () => Promise.resolve(boxes.slice(0, 1)) })
    expect((await run([step], gone.page)).detail).toContain("#b")
  })

  it("tells a page that does not answer from a check that fails", async () => {
    const down = driver({ open: () => Promise.resolve("The server did not answer.") })
    expect(await run([{ _tag: "Navigate", path: "/" }], down.page)).toMatchObject({
      outcome: "stopped",
      detail: "The server did not answer.",
    })
    const thrown = driver({ find: () => Promise.reject(new Error("The page was closed.")) })
    expect((await run([click()], thrown.page)).detail).toBe("The page was closed.")
  })

  it("stops between steps when cancelled", async () => {
    const { did, page } = driver()
    expect((await run([click()], page, { cancelled: () => true })).outcome).toBe("stopped")
    expect(did).toEqual([])
  })
})

describe("recording", () => {
  const element = { tag: "button", type: "button", role: "", inForm: false, name: "", at: 1 }

  it("starts at the page, and leaves out fields that may hold a secret", () => {
    const steps = startRecording("http://localhost:3000/login?next=%2F")
    expect(steps[0]).toMatchObject({ _tag: "Navigate" })
    const recorded = recordClicks({ steps, left: 0 }, [
      { ...element, selector: "#menu", label: "Menu" },
      { ...element, selector: "#pw", label: "Password", tag: "input", type: "password" },
      { ...element, selector: "#go", label: "Delete", type: "submit" },
    ])
    expect(recorded.left).toBe(1)
    expect(recorded.steps.slice(1)).toMatchObject([
      { selector: "#menu", sideEffect: false },
      { selector: "#go", sideEffect: true },
    ])
  })
})

describe("adjustments", () => {
  it("tells what moves from what stays", () => {
    const box = { x: 10, y: 20, width: 100, height: 40 }
    const text = adjustmentMessage({
      url: "http://localhost:3000/",
      viewport: { width: 1440, height: 900 },
      elements: [
        { selector: "#a", label: "a", text: "Save", dx: 12, dy: -4, box },
        { selector: "#b", label: "b", text: "", dx: 0, dy: 0, box },
      ],
    })
    expect(text).toContain('- `#a` ("Save"), 100×40 at (10, 20): +12px across, -4px down')
    expect(text).toContain("Keep these where they are:\n- `#b`")
  })
})

describe("what an adjustment leaves out", () => {
  it("hides a secret in the address", () => {
    const text = adjustmentMessage({
      url: "http://localhost:3000/?token=abcdef1234567890abcdef",
      viewport: { width: 390, height: 844 },
      elements: [],
    })
    expect(text).not.toContain("abcdef1234567890")
  })
})

describe("addresses", () => {
  it("keeps the page and changes the server", () => {
    const path = pathOf("http://localhost:3000/reports?days=7#top")
    expect(path).toBe("/reports?days=7#top")
    expect(onServer("http://localhost:4000/old", path)).toBe(
      "http://localhost:4000/reports?days=7#top",
    )
    expect(pathOf("nonsense")).toBe("/")
  })
})

describe("pairs of pictures", () => {
  const capture = (id: string, pairId: string, role: Capture["role"], minute: number): Capture => ({
    id,
    sessionId: SessionId.make("s"),
    pairId,
    role,
    label: pairId,
    frame: { url: "/", width: 1, height: 1, scale: 1, scrollX: 0, scrollY: 0 },
    manual: false,
    masks: [],
    consoleErrors: 0,
    networkErrors: 0,
    createdAt: `2026-01-01T12:0${minute}:00.000Z`,
  })

  it("uses the newest of each side, newest pair first", () => {
    const pairs = pairsOf([
      capture("1", "home", "before", 0),
      capture("2", "home", "after", 1),
      capture("3", "home", "after", 2),
      capture("4", "login", "before", 5),
      capture("5", "flow", "step", 6),
    ])
    expect(pairs.map((pair) => [pair.id, pair.before?.id, pair.after?.id])).toEqual([
      ["login", "4", undefined],
      ["home", "1", "3"],
    ])
  })

  it("counts the errors of a page", () => {
    expect(errorsIn({ consoleErrors: 0, networkErrors: 0 })).toBe("no errors")
    expect(errorsIn({ consoleErrors: 2, networkErrors: 1 })).toBe(
      "errors: 2 in the console, 1 on the network",
    )
  })

  it("puts the difference in words", () => {
    expect(changedShare(0, 0)).toBe("Everything is masked.")
    expect(changedShare(0, 10)).toBe("No difference outside the masks.")
    expect(changedShare(1, 100_000)).toContain("Less than 0.1%")
    expect(changedShare(25, 100)).toContain("25.0%")
  })
})
