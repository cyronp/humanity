import { describe, expect, it } from "vitest"
import { parseLineTarget } from "@/features/files/EditorJump"
import { absolutePathOf } from "@/features/files/entries"
import { replacementFor } from "@/features/files/fileSearchView"
import { filesActionFor } from "@/features/files/openRequest"
import { buildFileTree } from "@/features/files/tree"
import { isCheatsheetKey } from "@/features/shortcuts/cheatsheet"
import {
  matchesKeys,
  matchesShortcut,
  SHORTCUT_CATEGORIES,
  SHORTCUTS,
  searchShortcuts,
  shortcutCaps,
  shortcutLabel,
} from "@/lib/shortcuts"

const press = (
  key: string,
  modifiers: Partial<Record<"ctrl" | "meta" | "shift" | "alt", boolean>>,
) => ({
  key,
  ctrlKey: modifiers.ctrl ?? false,
  metaKey: modifiers.meta ?? false,
  shiftKey: modifiers.shift ?? false,
  altKey: modifiers.alt ?? false,
})

describe("shortcut registry", () => {
  it("gives every shortcut a known category and a unique id", () => {
    const ids = SHORTCUTS.map((shortcut) => shortcut.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const shortcut of SHORTCUTS) expect(SHORTCUT_CATEGORIES).toContain(shortcut.category)
  })

  it("matches Mod as Ctrl off a Mac and Command on one", () => {
    expect(matchesKeys("Mod+Shift+F", press("F", { ctrl: true, shift: true }), false)).toBe(true)
    expect(matchesKeys("Mod+Shift+F", press("f", { meta: true, shift: true }), true)).toBe(true)
    expect(matchesKeys("Mod+Shift+F", press("f", { ctrl: true }), false)).toBe(false)
    expect(matchesShortcut("editor.line", press("g", { ctrl: true }), true)).toBe(true)
    expect(matchesShortcut("editor.line", press("g", { meta: true }), true)).toBe(false)
  })

  it("reads the arrow keys, and Source control's own key on a Mac", () => {
    expect(matchesShortcut("thread.step", press("ArrowDown", { alt: true }), false)).toBe(true)
    expect(matchesShortcut("thread.step", press("ArrowUp", { alt: true }), true)).toBe(true)
    expect(matchesShortcut("thread.step", press("ArrowDown", {}), false)).toBe(false)
    expect(matchesShortcut("tool.git", press("G", { ctrl: true, shift: true }), false)).toBe(true)
    expect(matchesShortcut("tool.git", press("G", { ctrl: true, shift: true }), true)).toBe(true)
    expect(matchesShortcut("tool.git", press("g", { meta: true, shift: true }), true)).toBe(false)
    expect(shortcutLabel("thread.step", true)).toBe("⌥↓")
  })

  it("gives no two actions of the same place the same keys", () => {
    const everywhere = SHORTCUTS.filter(
      ({ category }) => category === "Navigation" || category === "Chat & Composer",
    ).flatMap(({ keys }) => keys.filter((keys) => keys.includes("+")))
    const alone = everywhere.filter((keys) => keys !== "Shift+Enter")
    expect(new Set(alone).size).toBe(alone.length)
  })

  it("shows keys the way each platform writes them", () => {
    expect(shortcutCaps("Mod+Shift+P", false)).toEqual(["Ctrl", "Shift", "P"])
    expect(shortcutCaps("Mod+Shift+P", true)).toEqual(["⌘", "⇧", "P"])
    expect(shortcutLabel("files.quickOpen", false)).toBe("Ctrl+P")
    expect(shortcutLabel("editor.symbol", true)).toBe("⌃⇧O")
  })

  it("finds shortcuts by action, category or key", () => {
    expect(searchShortcuts("terminal new", false).map((each) => each.id)).toEqual(["terminal.new"])
    expect(searchShortcuts("ctrl+g", false).map((each) => each.id)).toContain("editor.line")
    expect(searchShortcuts("", false)).toHaveLength(SHORTCUTS.length)
  })

  it("routes the file shortcuts and opens the cheatsheet only outside text boxes", () => {
    expect(filesActionFor(press("p", { ctrl: true }), false)).toBe("quickOpen")
    expect(filesActionFor(press("F", { ctrl: true, shift: true }), false)).toBe("search")
    expect(filesActionFor(press("h", { meta: true, shift: true }), true)).toBe("replace")
    expect(filesActionFor(press("p", { ctrl: true, shift: true }), false)).toBeUndefined()
    expect(isCheatsheetKey({ ...press("?", { shift: true }), target: null })).toBe(true)
    expect(isCheatsheetKey({ ...press("?", { ctrl: true }), target: null })).toBe(false)
  })
})

describe("editor helpers", () => {
  it("reads a line, or line:column, and keeps it inside the file", () => {
    expect(parseLineTarget("42", 100)).toEqual({ line: 42, column: 1 })
    expect(parseLineTarget(" 7:12 ", 100)).toEqual({ line: 7, column: 12 })
    expect(parseLineTarget("500", 80)).toEqual({ line: 80, column: 1 })
    expect(parseLineTarget("0", 80)).toBeUndefined()
    expect(parseLineTarget("abc", 80)).toBeUndefined()
  })

  it("previews a regex replacement with its groups", () => {
    const options = { query: "(\\w+)Range", caseSensitive: true, wholeWord: false, regex: true }
    expect(replacementFor("dateRange", options, "$1Span")).toBe("dateSpan")
    expect(replacementFor("x", { ...options, regex: false }, "$1")).toBe("$1")
  })

  it("shows a new empty folder in the tree and builds absolute paths", () => {
    const nodes = buildFileTree(["src/a.ts"], ["src/empty", "docs"])
    expect(nodes.get("src/empty")?.folder).toBe(true)
    expect(nodes.get("")?.children).toEqual(["docs", "src"])
    expect(absolutePathOf("C:\\work\\repo", "src/a.ts")).toBe("C:\\work\\repo\\src\\a.ts")
    expect(absolutePathOf("/home/me/repo/", "src/a.ts")).toBe("/home/me/repo/src/a.ts")
  })
})
