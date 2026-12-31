import type { FileEntry, SymbolEntry } from "@humanity/contracts"
import { cn } from "cn"
import { Braces } from "lucide-react"
import { useEffect } from "react"
import { ScrollArea } from "@/components/ui/scroll-area"
import { type MentionOption, mentionOptionKey } from "./fileMention.ts"
import { FileTypeIcon } from "./FileTypeIcon.tsx"
import type { FileMentionMenuState } from "./useFileMention.ts"

export const fileMentionIds = (base: string) => ({
  list: `${base}-files`,
  option: (index: number) => `${base}-file-${index}`,
})

const splitPath = (entry: FileEntry) => {
  const slash = entry.path.lastIndexOf("/")
  return {
    name: entry.path.slice(slash + 1) + (entry.kind === "directory" ? "/" : ""),
    folder: slash === -1 ? "" : entry.path.slice(0, slash),
  }
}

export function FileMentionMenu({
  menu,
  idBase,
}: {
  readonly menu: FileMentionMenuState
  readonly idBase: string
}) {
  const ids = fileMentionIds(idBase)

  useEffect(() => {
    document
      .getElementById(fileMentionIds(idBase).option(menu.highlighted))
      ?.scrollIntoView({ block: "nearest" })
  }, [idBase, menu.highlighted])

  const status =
    menu.error ??
    (menu.entries.length > 0
      ? undefined
      : menu.searching
        ? "Searching files…"
        : "No matching files or symbols")

  return (
    <div
      data-slot="file-mention-menu"
      onMouseDown={(event) => event.preventDefault()}
      className="absolute animate-in fade-in-0 slide-in-from-bottom-2 duration-100 ease-out inset-x-0 bottom-[calc(100%-1.75rem)] overflow-hidden rounded-t-[25px] border border-b-0 border-border/60 bg-card pb-7 text-sm text-card-foreground shadow-md"
    >
      <ScrollArea viewportClassName="max-h-72 scroll-fade-y scroll-py-4">
        <div id={ids.list} role="listbox" aria-label="Files, folders and symbols" className="p-1.5">
          {status !== undefined && menu.entries.length === 0 ? (
            <p className="px-3.75 py-2 text-2sm text-muted-foreground" role="status">
              {status}
            </p>
          ) : (
            menu.entries.map((option, index) => (
              <div
                key={mentionOptionKey(option)}
                id={ids.option(index)}
                role="option"
                aria-selected={index === menu.highlighted}
                onMouseEnter={() => menu.highlight(index)}
                onClick={() => menu.pick(option)}
                className={cn(
                  "flex cursor-default items-center gap-2.5 px-3.75 py-1.5 select-none smooth-12",
                  index === menu.highlighted && "bg-foreground/10",
                  option.type === "symbol" &&
                    index > 0 &&
                    menu.entries[index - 1]?.type === "file" &&
                    "mt-1",
                )}
              >
                {option.type === "file" ? (
                  <FileRow entry={option.entry} />
                ) : (
                  <SymbolRow symbol={option.symbol} />
                )}
              </div>
            ))
          )}
        </div>
      </ScrollArea>
    </div>
  )
}

function FileRow({ entry }: { readonly entry: FileEntry }) {
  const { name, folder } = splitPath(entry)
  return (
    <>
      <FileTypeIcon path={entry.path} directory={entry.kind === "directory"} />
      <span className="max-w-[70%] shrink-0 truncate">{name}</span>
      {folder !== "" && (
        <span className="min-w-0 truncate text-xs text-muted-foreground" dir="rtl">
          <bdi>{folder}</bdi>
        </span>
      )}
    </>
  )
}

function SymbolRow({ symbol }: { readonly symbol: SymbolEntry }) {
  return (
    <>
      <Braces className="size-4 shrink-0 text-muted-foreground" />
      <span className="max-w-[50%] shrink-0 truncate font-mono text-xs">{symbol.name}</span>
      <span className="shrink-0 text-xs text-muted-foreground">{symbol.kind}</span>
      <span className="min-w-0 truncate text-xs text-muted-foreground" dir="rtl">
        <bdi>{`${symbol.path}:${symbol.line}`}</bdi>
      </span>
    </>
  )
}

export type { MentionOption }
