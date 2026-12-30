export interface ShortcutKey {
  readonly key: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
}

export const isMac = (): boolean =>
  typeof navigator !== "undefined" && /mac|iphone|ipad/i.test(navigator.platform)

export const modPressed = (event: ShortcutKey, mac: boolean): boolean =>
  mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey

export const modKey = (): string => (isMac() ? "⌘" : "Ctrl")

export const modShortcut = (keys: string): string =>
  isMac() ? `⌘${keys.replace("Shift+", "⇧")}` : `Ctrl+${keys}`

export const controlShortcut = (shortcut: string): string =>
  isMac() ? shortcut.replace("Ctrl+Shift+", "⌃⇧").replace("Ctrl+", "⌃") : shortcut

export const insideTerminal = (target: EventTarget | null): boolean =>
  typeof Element !== "undefined" &&
  target instanceof Element &&
  target.closest(".xterm, [data-terminal-dock]") !== null

export const SHORTCUT_CATEGORIES = [
  "Navigation",
  "Chat & Composer",
  "Review & Approvals",
  "Files & Editor",
  "Terminal",
  "Browser",
] as const

export type ShortcutCategory = (typeof SHORTCUT_CATEGORIES)[number]

export interface Shortcut {
  readonly id: string
  readonly category: ShortcutCategory
  readonly title: string
  readonly keys: ReadonlyArray<string>
  readonly macKeys?: ReadonlyArray<string> | undefined
  readonly note?: string | undefined
}

export const SHORTCUTS = [
  {
    id: "palette.open",
    category: "Navigation",
    title: "Open the command palette",
    keys: ["Mod+K", "Mod+Shift+P"],
  },
  { id: "thread.new", category: "Navigation", title: "New thread", keys: ["Mod+Shift+O"] },
  { id: "shortcuts.open", category: "Navigation", title: "Show keyboard shortcuts", keys: ["?"] },
  {
    id: "sidebar.toggle",
    category: "Navigation",
    title: "Show or hide the sidebar",
    keys: ["Mod+B"],
  },
  {
    id: "focus.toggle",
    category: "Navigation",
    title: "Enter or leave focus mode",
    keys: ["Mod+."],
  },
  {
    id: "thread.number",
    category: "Navigation",
    title: "Go to a thread by its place in the sidebar",
    keys: ["Mod+1…9"],
  },
  {
    id: "thread.next",
    category: "Navigation",
    title: "Go to the next thread that needs you",
    keys: ["Mod+J"],
  },
  {
    id: "thread.step",
    category: "Navigation",
    title: "Go to the next or previous thread",
    keys: ["Alt+↓", "Alt+↑"],
  },
  {
    id: "thread.beside",
    category: "Navigation",
    title: "Open a thread beside the one you are in",
    keys: ["Alt+Click"],
    note: "On a thread, in the sidebar or in a message",
  },
  {
    id: "thread.other",
    category: "Navigation",
    title: "Go to the other thread",
    keys: ["F6"],
    note: "With two side by side",
  },
  { id: "thread.search", category: "Navigation", title: "Search this thread", keys: ["Mod+F"] },
  {
    id: "thread.search.step",
    category: "Navigation",
    title: "Next or previous hit in the thread",
    keys: ["Enter", "Shift+Enter"],
    note: "In the thread search",
  },
  {
    id: "tool.git",
    category: "Navigation",
    title: "Show or hide Source control",
    keys: ["Mod+Shift+G"],
    macKeys: ["Ctrl+Shift+G"],
  },
  {
    id: "tool.browser",
    category: "Navigation",
    title: "Show or hide the Browser",
    keys: ["Mod+Shift+B"],
  },
  {
    id: "tool.files",
    category: "Navigation",
    title: "Show or hide Files",
    keys: ["Mod+Shift+E"],
  },
  {
    id: "composer.send",
    category: "Chat & Composer",
    title: "Send the message",
    keys: ["Enter"],
    note: "Or Mod+Enter, if you chose it in Settings",
  },
  { id: "composer.newline", category: "Chat & Composer", title: "New line", keys: ["Shift+Enter"] },
  {
    id: "composer.steer",
    category: "Chat & Composer",
    title: "Steer the turn that is running",
    keys: ["Alt+Enter"],
  },
  {
    id: "composer.stop",
    category: "Chat & Composer",
    title: "Stop the agent",
    keys: ["Esc"],
    note: "In the message box",
  },
  {
    id: "composer.model",
    category: "Chat & Composer",
    title: "Choose the model and reasoning",
    keys: ["Mod+/"],
  },
  {
    id: "composer.permissions",
    category: "Chat & Composer",
    title: "Choose the permissions",
    keys: ["Mod+Shift+M"],
  },
  {
    id: "composer.voice",
    category: "Chat & Composer",
    title: "Start or stop voice input",
    keys: ["Mod+Shift+D"],
  },
  {
    id: "composer.history",
    category: "Chat & Composer",
    title: "Your earlier or later prompts",
    keys: ["↑", "↓"],
    note: "From the start or end of the box",
  },
  { id: "composer.skills", category: "Chat & Composer", title: "Pick a skill", keys: ["/"] },
  { id: "composer.files", category: "Chat & Composer", title: "Mention a file", keys: ["@"] },
  {
    id: "question.answer",
    category: "Chat & Composer",
    title: "Pick an answer to the agent's question",
    keys: ["1…9"],
  },
  {
    id: "inbox.open",
    category: "Review & Approvals",
    title: "Open the approval inbox",
    keys: ["Mod+Shift+A"],
  },
  {
    id: "decision.allow",
    category: "Review & Approvals",
    title: "Allow, deny, or comment on a request",
    keys: ["A", "D", "C"],
  },
  {
    id: "inbox.step",
    category: "Review & Approvals",
    title: "Next or previous request in the inbox",
    keys: ["J", "K"],
  },
  {
    id: "diff.step",
    category: "Review & Approvals",
    title: "Next or previous file or hunk in the diff",
    keys: ["J", "K"],
  },
  {
    id: "diff.act",
    category: "Review & Approvals",
    title: "Mark the file as viewed, or comment on it",
    keys: ["V", "C"],
  },
  {
    id: "review.send",
    category: "Review & Approvals",
    title: "Send a review comment or reply",
    keys: ["Mod+Enter"],
  },
  { id: "files.quickOpen", category: "Files & Editor", title: "Go to a file", keys: ["Mod+P"] },
  {
    id: "files.search",
    category: "Files & Editor",
    title: "Search in files",
    keys: ["Mod+Shift+F"],
  },
  {
    id: "files.replace",
    category: "Files & Editor",
    title: "Replace in files",
    keys: ["Mod+Shift+H"],
  },
  { id: "editor.save", category: "Files & Editor", title: "Save", keys: ["Mod+S"] },
  { id: "editor.find", category: "Files & Editor", title: "Find in the file", keys: ["Mod+F"] },
  { id: "editor.line", category: "Files & Editor", title: "Go to a line", keys: ["Ctrl+G"] },
  {
    id: "editor.symbol",
    category: "Files & Editor",
    title: "Go to a symbol",
    keys: ["Ctrl+Shift+O"],
  },
  { id: "editor.close", category: "Files & Editor", title: "Close the tab", keys: ["Mod+W"] },
  {
    id: "editor.recent",
    category: "Files & Editor",
    title: "Switch to a recent tab",
    keys: ["Ctrl+Tab"],
    note: "Hold Ctrl and press Tab again to go further back",
  },
  {
    id: "terminal.toggle",
    category: "Terminal",
    title: "Show or hide the terminals",
    keys: ["Ctrl+`"],
  },
  { id: "terminal.new", category: "Terminal", title: "New terminal", keys: ["Ctrl+Shift+`"] },
  {
    id: "terminal.cycle",
    category: "Terminal",
    title: "Next or previous terminal",
    keys: ["Ctrl+PageDown", "Ctrl+PageUp"],
  },
  {
    id: "terminal.copy",
    category: "Terminal",
    title: "Copy the selection",
    keys: ["Ctrl+Shift+C"],
    macKeys: ["Mod+C"],
  },
  {
    id: "terminal.paste",
    category: "Terminal",
    title: "Paste",
    keys: ["Ctrl+V", "Shift+Insert"],
    macKeys: ["Mod+V"],
  },
  {
    id: "terminal.find",
    category: "Terminal",
    title: "Find in the terminal",
    keys: ["Mod+F"],
  },
  {
    id: "browser.find",
    category: "Browser",
    title: "Find in the page",
    keys: ["Mod+F"],
    note: "In the desktop app",
  },
  {
    id: "browser.escape",
    category: "Browser",
    title: "Close the find bar",
    keys: ["Esc"],
  },
] as const satisfies ReadonlyArray<Shortcut>

export type ShortcutId = (typeof SHORTCUTS)[number]["id"]

const MAC_CAPS: Readonly<Record<string, string>> = {
  Mod: "⌘",
  Ctrl: "⌃",
  Shift: "⇧",
  Alt: "⌥",
}

export const shortcutCaps = (keys: string, mac: boolean): ReadonlyArray<string> =>
  keys === "+"
    ? ["+"]
    : keys
        .split("+")
        .map((part) => (mac ? (MAC_CAPS[part] ?? part) : part === "Mod" ? "Ctrl" : part))

export const keysOf = (shortcut: Shortcut, mac: boolean): ReadonlyArray<string> =>
  mac && shortcut.macKeys !== undefined ? shortcut.macKeys : shortcut.keys

export const shortcutLabel = (id: ShortcutId, mac: boolean = isMac()): string => {
  const shortcut: Shortcut | undefined = SHORTCUTS.find((each) => each.id === id)
  const first = shortcut === undefined ? undefined : keysOf(shortcut, mac)[0]
  if (first === undefined) return ""
  return shortcutCaps(first, mac).join(mac ? "" : "+")
}

const KEY_NAMES: Readonly<Record<string, string>> = { "↑": "ArrowUp", "↓": "ArrowDown" }

export const matchesKeys = (keys: string, event: ShortcutKey, mac: boolean): boolean => {
  const parts = keys.split("+")
  const last = parts.at(-1) ?? ""
  const key = KEY_NAMES[last] ?? last
  const wants = new Set(parts.slice(0, -1))
  const ctrl = wants.has("Ctrl") || (wants.has("Mod") && !mac)
  const meta = wants.has("Mod") && mac
  return (
    event.key.toLowerCase() === key.toLowerCase() &&
    event.ctrlKey === ctrl &&
    event.metaKey === meta &&
    event.shiftKey === wants.has("Shift") &&
    event.altKey === wants.has("Alt")
  )
}

export const matchesShortcut = (id: ShortcutId, event: ShortcutKey, mac: boolean): boolean => {
  const shortcut: Shortcut | undefined = SHORTCUTS.find((each) => each.id === id)
  return (
    shortcut !== undefined && keysOf(shortcut, mac).some((keys) => matchesKeys(keys, event, mac))
  )
}

export const searchShortcuts = (query: string, mac: boolean): ReadonlyArray<Shortcut> => {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== "")
  if (words.length === 0) return SHORTCUTS
  return SHORTCUTS.filter((shortcut: Shortcut) => {
    const text = [
      shortcut.title,
      shortcut.category,
      shortcut.note ?? "",
      ...keysOf(shortcut, mac).flatMap((keys) => [keys, shortcutCaps(keys, mac).join("+")]),
    ]
      .join(" ")
      .toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

export const isTypingTarget = (target: EventTarget | null): boolean =>
  typeof Element !== "undefined" &&
  target instanceof Element &&
  ((target instanceof HTMLElement && target.isContentEditable) ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
    target.closest(".cm-editor, .xterm, [data-terminal-dock], webview") !== null)
