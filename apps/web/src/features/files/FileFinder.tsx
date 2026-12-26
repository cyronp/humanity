import { useAtomSet } from "@effect/atom-react"
import type { FileEntry, SessionId } from "@humanity/contracts"
import { Exit } from "effect"
import { X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { searchSessionFilesAtom } from "@/features/session/atoms"
import { FileEntryLabel } from "./FileEntryLabel.tsx"

/** Turns the whole Files tool into its search, over the tree and the editor it goes back to. */
export function FileFinder({
  sessionId,
  recent,
  icons,
  onPick,
  onClose,
}: {
  readonly sessionId: SessionId
  readonly recent: ReadonlyArray<string>
  readonly icons: boolean
  readonly onPick: (path: string) => void
  readonly onClose: () => void
}) {
  const search = useAtomSet(searchSessionFilesAtom, { mode: "promiseExit" })
  const [query, setQuery] = useState("")
  const [found, setFound] = useState<{
    readonly query: string
    readonly files: ReadonlyArray<FileEntry>
  }>()
  const [selected, setSelected] = useState("")
  const input = useRef<HTMLInputElement>(null)
  const before = useRef<Element | null>(null)

  useEffect(() => {
    before.current ??= document.activeElement
    input.current?.focus()
  }, [])

  useEffect(() => {
    let current = true
    void search({ payload: { sessionId, query, recent: [...recent] } }).then((exit) => {
      if (!current || Exit.isFailure(exit)) return
      const files = exit.value.filter((entry) => entry.kind === "file")
      const first = query === "" ? files.find((file) => recent.includes(file.path)) : undefined
      setFound({ query, files })
      setSelected((first ?? files[0])?.path ?? "")
    })
    return () => {
      current = false
    }
  }, [query, recent, search, sessionId])

  const leave = () => {
    onClose()
    const back = before.current
    requestAnimationFrame(() => {
      if (back instanceof HTMLElement && back.isConnected) back.focus()
    })
  }

  const files = found?.files ?? []
  const wasOpen = found?.query === "" ? files.filter((file) => recent.includes(file.path)) : []
  const others = files.filter((file) => !wasOpen.includes(file))
  const rows = (list: ReadonlyArray<FileEntry>) =>
    list.map((entry) => (
      <CommandItem
        key={entry.path}
        value={entry.path}
        check={false}
        onSelect={() => {
          onClose()
          onPick(entry.path)
        }}
      >
        <FileEntryLabel path={entry.path} icons={icons} />
      </CommandItem>
    ))

  return (
    <Command
      role="search"
      aria-label="Go to a file"
      shouldFilter={false}
      value={selected}
      onValueChange={setSelected}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.preventDefault()
        event.stopPropagation()
        leave()
      }}
      className="absolute inset-0 z-20 bg-(--tray)"
    >
      <div className="flex shrink-0 items-center pr-1.5 **:data-[slot=button]:rounded-[10px] *:first:min-w-0 *:first:flex-1">
        <CommandInput
          ref={input}
          value={query}
          onValueChange={setQuery}
          placeholder="Go to a file"
        />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close the search"
          title="Close the search (Esc)"
          onClick={leave}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.stopPropagation()
          }}
        >
          <X />
        </Button>
      </div>
      <div className="well flex min-h-0 flex-1 flex-col overflow-hidden smooth-15">
        <CommandList well={false} className="max-h-full">
          {found !== undefined && <CommandEmpty>No file matches.</CommandEmpty>}
          {wasOpen.length > 0 ? (
            <>
              <CommandGroup heading="Open now">{rows(wasOpen)}</CommandGroup>
              {others.length > 0 && <CommandGroup heading="Files">{rows(others)}</CommandGroup>}
            </>
          ) : (
            rows(others)
          )}
        </CommandList>
      </div>
    </Command>
  )
}
