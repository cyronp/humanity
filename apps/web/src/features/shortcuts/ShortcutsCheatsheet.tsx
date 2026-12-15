import { Keyboard, Search } from "lucide-react"
import { Fragment, useEffect, useMemo, useState, useSyncExternalStore } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import {
  isMac,
  keysOf,
  SHORTCUT_CATEGORIES,
  type Shortcut,
  shortcutCaps,
  searchShortcuts,
} from "@/lib/shortcuts"
import {
  isCheatsheetKey,
  isShortcutsShown,
  openShortcuts,
  setShortcutsShown,
  subscribeShortcuts,
} from "./cheatsheet.ts"

export function ShortcutsCheatsheet() {
  const open = useSyncExternalStore(subscribeShortcuts, isShortcutsShown)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isCheatsheetKey(event)) return
      event.preventDefault()
      openShortcuts()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  const commands = useMemo(
    (): ReadonlyArray<PaletteCommand> => [
      {
        id: "shortcuts.open",
        title: "Keyboard shortcuts",
        group: "General",
        shortcut: "?",
        keywords: ["keys", "hotkeys", "cheatsheet", "bindings", "help"],
        icon: <Keyboard />,
        run: openShortcuts,
      },
    ],
    [],
  )
  usePaletteCommands("shortcuts", commands)

  return (
    <Dialog open={open} onOpenChange={setShortcutsShown}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-3 sm:max-w-4xl">
        {open && <Cheatsheet />}
      </DialogContent>
    </Dialog>
  )
}

function Cheatsheet() {
  const mac = isMac()
  const [query, setQuery] = useState("")
  const found = useMemo(() => searchShortcuts(query, mac), [query, mac])
  const groups = SHORTCUT_CATEGORIES.map((category) => ({
    category,
    shortcuts: found.filter((shortcut) => shortcut.category === category),
  })).filter((group) => group.shortcuts.length > 0)
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Keyboard className="size-4 text-muted-foreground" />
          Keyboard shortcuts
        </DialogTitle>
        <DialogDescription>
          Press ? anywhere outside a text box to open this list.
        </DialogDescription>
      </DialogHeader>
      <label className="flex h-9 items-center gap-2 rounded-md border px-2.5 focus-within:ring-2 focus-within:ring-ring/40">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by action or key, e.g. terminal or Shift"
          aria-label="Search the shortcuts"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          spellCheck={false}
        />
      </label>
      <div className="min-h-0 flex-1 overflow-y-auto pr-1 scrollbar-thin">
        {groups.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No shortcut matches “{query}”.
          </p>
        ) : (
          <div className="columns-1 gap-x-8 md:columns-2">
            {groups.map((group) => (
              <section key={group.category} className="mb-5 break-inside-avoid">
                <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {group.category}
                </h3>
                <ul className="divide-y rounded-md border">
                  {group.shortcuts.map((shortcut) => (
                    <ShortcutRow key={shortcut.id} shortcut={shortcut} mac={mac} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </>
  )
}

function ShortcutRow({ shortcut, mac }: { readonly shortcut: Shortcut; readonly mac: boolean }) {
  return (
    <li className="flex items-center gap-3 px-3 py-1.5 text-sm">
      <span className="min-w-0 flex-1">
        {shortcut.title}
        {shortcut.note !== undefined && (
          <span className="block text-xs text-muted-foreground">
            {shortcut.note.replace("Mod+", mac ? "⌘" : "Ctrl+")}
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {keysOf(shortcut, mac).map((keys, index) => (
          <Fragment key={keys}>
            {index > 0 && <span className="text-xs text-muted-foreground">or</span>}
            <KbdGroup>
              {shortcutCaps(keys, mac).map((cap) => (
                <Kbd key={cap} className="min-w-6 border bg-background font-mono">
                  {cap}
                </Kbd>
              ))}
            </KbdGroup>
          </Fragment>
        ))}
      </span>
    </li>
  )
}
