import { Keyboard, Search } from "lucide-react"
import { Fragment, useEffect, useMemo, useState, useSyncExternalStore } from "react"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { ScrollArea } from "@/components/ui/scroll-area"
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
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-3xl">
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
      <DialogTitle className="sr-only">Keyboard shortcuts</DialogTitle>
      <DialogDescription className="sr-only">
        Press ? anywhere outside a text box to open this list.
      </DialogDescription>
      <label className="flex h-10 shrink-0 items-center gap-2.5 pr-10 pl-3.75">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search keyboard shortcuts"
          aria-label="Search the shortcuts"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          spellCheck={false}
        />
      </label>
      <div className="well flex min-h-0 flex-1 flex-col overflow-hidden smooth-16">
        <ScrollArea
          className="min-h-0"
          viewportClassName="scroll-fade-y p-1 [--scroll-fade-size:1.5rem]"
        >
          {groups.length === 0 ? (
            <p className="px-2.5 py-2 text-2sm text-muted-foreground">
              No shortcut matches “{query}”.
            </p>
          ) : (
            <div className="columns-1 gap-x-4 md:columns-2">
              {groups.map((group) => (
                <section key={group.category} className="break-inside-avoid pb-3">
                  <h3 className="px-2.5 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                    {group.category}
                  </h3>
                  <ul>
                    {group.shortcuts.map((shortcut) => (
                      <ShortcutRow key={shortcut.id} shortcut={shortcut} mac={mac} />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </ScrollArea>
      </div>
    </>
  )
}

function ShortcutRow({ shortcut, mac }: { readonly shortcut: Shortcut; readonly mac: boolean }) {
  return (
    <li className="flex items-center gap-3 px-2.5 py-1 text-2sm">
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
                <Kbd key={cap} className="min-w-6">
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
