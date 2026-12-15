import { useAtomSet } from "@effect/atom-react"
import { isSymbolQuery, type SessionId, type SymbolEntry, symbolsInFile } from "@humanity/contracts"
import { Exit } from "effect"
import { Hash, Shapes } from "lucide-react"
import { type KeyboardEvent, useEffect, useMemo, useState } from "react"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { searchSymbolsAtom } from "@/features/session/atoms"
import { nameOf } from "./tree.ts"

export type JumpMode = "line" | "symbol"

const SYMBOL_DELAY_MS = 150

export const parseLineTarget = (
  input: string,
  lines: number,
): { readonly line: number; readonly column: number } | undefined => {
  const match = /^\s*(\d+)\s*(?::\s*(\d+))?\s*$/.exec(input)
  if (match === null) return undefined
  const line = Number(match[1])
  if (line < 1) return undefined
  return { line: Math.min(line, Math.max(lines, 1)), column: Math.max(Number(match[2] ?? 1), 1) }
}

export function EditorJump({
  mode,
  sessionId,
  path,
  content,
  onJump,
  onClose,
}: {
  readonly mode: JumpMode
  readonly sessionId: SessionId
  readonly path: string
  readonly content: string
  readonly onJump: (path: string, line: number, column: number) => void
  readonly onClose: () => void
}) {
  const lines = useMemo(() => content.split("\n").length, [content])
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return
    event.preventDefault()
    event.stopPropagation()
    onClose()
  }
  return (
    <div
      className="pointer-events-auto absolute inset-x-0 top-2 z-20 mx-auto w-[min(32rem,calc(100%-2rem))] overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-lg"
      onKeyDown={onKeyDown}
    >
      {mode === "line" ? (
        <LineJump lines={lines} onJump={(line, column) => onJump(path, line, column)} />
      ) : (
        <SymbolJump sessionId={sessionId} path={path} content={content} onJump={onJump} />
      )}
    </div>
  )
}

function LineJump({
  lines,
  onJump,
}: {
  readonly lines: number
  readonly onJump: (line: number, column: number) => void
}) {
  const [value, setValue] = useState("")
  const target = parseLineTarget(value, lines)
  return (
    <form
      className="flex flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        if (target !== undefined) onJump(target.line, target.column)
      }}
    >
      <div className="flex items-center gap-2 border-b px-3">
        <Hash className="size-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
          aria-label="Go to line"
          placeholder={`Go to line 1–${lines}, or line:column`}
          className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          spellCheck={false}
        />
      </div>
      <p className="px-3 py-2 text-xs text-muted-foreground">
        {value.trim() === ""
          ? `The file has ${lines} lines.`
          : target === undefined
            ? "Type a line number, or line:column."
            : `Enter goes to line ${target.line}, column ${target.column}.`}
      </p>
    </form>
  )
}

function SymbolJump({
  sessionId,
  path,
  content,
  onJump,
}: {
  readonly sessionId: SessionId
  readonly path: string
  readonly content: string
  readonly onJump: (path: string, line: number, column: number) => void
}) {
  const searchSymbols = useAtomSet(searchSymbolsAtom, { mode: "promiseExit" })
  const [query, setQuery] = useState("")
  const [found, setFound] = useState<{
    readonly query: string
    readonly symbols: ReadonlyArray<SymbolEntry>
  }>()
  const local = useMemo(() => symbolsInFile(content), [content])
  const lowered = query.trim().toLowerCase()
  const here = local.filter((symbol) => symbol.name.toLowerCase().includes(lowered))
  const searching = isSymbolQuery(query.trim())

  useEffect(() => {
    const wanted = query.trim()
    if (!isSymbolQuery(wanted)) return
    let current = true
    const timer = window.setTimeout(() => {
      void searchSymbols({ payload: { sessionId, query: wanted } }).then((exit) => {
        if (current && Exit.isSuccess(exit)) setFound({ query: wanted, symbols: exit.value })
      })
    }, SYMBOL_DELAY_MS)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [query, searchSymbols, sessionId])

  const elsewhere =
    searching && found?.query === query.trim()
      ? found.symbols.filter((symbol) => symbol.path !== path)
      : []

  return (
    <Command shouldFilter={false} loop>
      <CommandInput
        autoFocus
        value={query}
        onValueChange={setQuery}
        placeholder={`Go to a symbol in ${nameOf(path)}, or type 2+ letters for the workspace`}
        aria-label="Go to a symbol"
      />
      <CommandList className="max-h-80">
        <CommandEmpty>No symbol matches.</CommandEmpty>
        {here.length > 0 && (
          <CommandGroup heading={`In ${nameOf(path)}`}>
            {here.map((symbol) => (
              <CommandItem
                key={`here:${symbol.line}:${symbol.name}`}
                value={`here:${symbol.line}:${symbol.name}`}
                onSelect={() => onJump(path, symbol.line, 1)}
              >
                <SymbolRow name={symbol.name} kind={symbol.kind} where={`${symbol.line}`} />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {elsewhere.length > 0 && (
          <CommandGroup heading="In the workspace">
            {elsewhere.map((symbol) => (
              <CommandItem
                key={`there:${symbol.path}:${symbol.line}:${symbol.name}`}
                value={`there:${symbol.path}:${symbol.line}:${symbol.name}`}
                onSelect={() => onJump(symbol.path, symbol.line, 1)}
              >
                <SymbolRow
                  name={symbol.name}
                  kind={symbol.kind}
                  where={`${symbol.path}:${symbol.line}`}
                />
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  )
}

function SymbolRow({
  name,
  kind,
  where,
}: {
  readonly name: string
  readonly kind: string
  readonly where: string
}) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <Shapes className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate font-mono text-[0.8125rem]">{name}</span>
      <span className="shrink-0 rounded bg-muted px-1.5 text-[0.6875rem] text-muted-foreground">
        {kind}
      </span>
      <span className="ml-auto min-w-0 truncate font-mono text-xs text-muted-foreground">
        {where}
      </span>
    </span>
  )
}
