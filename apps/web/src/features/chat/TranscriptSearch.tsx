import { useAtomValue } from "@effect/atom-react"
import { liveToolsAtom } from "@/features/session/atoms"
import type { SessionId, ChatMessage, ToolCall } from "@humanity/contracts"
import { ChevronDown, ChevronUp, ListTree, Search, X } from "lucide-react"
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react"
import { cn } from "cn"
import { IconButton } from "@/components/IconButton"
import { Input } from "@/components/ui/input"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  FILTER_LABELS,
  filterCounts,
  searchTranscript,
  stepHit,
  TRANSCRIPT_FILTERS,
  type TranscriptFilter,
  transcriptEntries,
  transcriptOutline,
} from "./transcriptIndex.ts"

export function TranscriptSearch({
  sessionId,
  messages,
  toolCalls,
  hasEarlier,
  onFocus,
  onClose,
}: {
  readonly sessionId: SessionId
  readonly messages: ReadonlyArray<ChatMessage>
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly hasEarlier: boolean
  readonly onFocus: (messageId: string) => void
  readonly onClose: () => void
}) {
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<TranscriptFilter>("all")
  const [current, setCurrent] = useState(-1)
  const input = useRef<HTMLInputElement>(null)
  const live = useAtomValue(liveToolsAtom(sessionId))
  const entries = useMemo(
    () => transcriptEntries(messages, live ? { ...toolCalls, ...live } : toolCalls),
    [messages, toolCalls, live],
  )
  const hits = useMemo(() => searchTranscript(entries, query, filter), [entries, query, filter])
  const counts = useMemo(() => filterCounts(entries, query), [entries, query])
  const outline = useMemo(() => transcriptOutline(entries), [entries])

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  const go = (index: number) => {
    const hit = hits[index]
    if (hit === undefined) return
    setCurrent(index)
    onFocus(hit.messageId)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault()
      onClose()
    } else if (event.key === "Enter") {
      event.preventDefault()
      go(stepHit(hits.length, current, event.shiftKey ? -1 : 1))
    }
  }

  const position =
    hits.length === 0
      ? query.trim() === "" && filter === "all"
        ? ""
        : "No results"
      : `${current === -1 ? "–" : current + 1} of ${hits.length}`

  return (
    <div
      role="search"
      aria-label="Search this thread"
      className="pointer-events-auto flex w-[min(40rem,calc(100%-2rem))] flex-col gap-1.5 border bg-popover p-1.5 shadow-lg smooth-20 **:data-[slot=button]:rounded-full"
      onKeyDown={onKeyDown}
    >
      <div className="flex items-center gap-1">
        <Search className="ml-1.5 size-4 shrink-0 text-muted-foreground" />
        <Input
          ref={input}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setCurrent(-1)
          }}
          placeholder="Search this thread"
          aria-label="Search this thread"
          className="h-7 border-0 bg-transparent px-1.5 shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        <span
          className="shrink-0 px-1 text-xs text-muted-foreground tabular-nums"
          aria-live="polite"
        >
          {position}
        </span>
        <IconButton
          variant="ghost"
          size="icon-xs"
          label="Previous result (Shift+Enter)"
          disabled={hits.length === 0}
          onClick={() => go(stepHit(hits.length, current, -1))}
        >
          <ChevronUp />
        </IconButton>
        <IconButton
          variant="ghost"
          size="icon-xs"
          label="Next result (Enter)"
          disabled={hits.length === 0}
          onClick={() => go(stepHit(hits.length, current, 1))}
        >
          <ChevronDown />
        </IconButton>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton variant="ghost" size="icon-xs" label="Jump to a turn">
              <ListTree />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-96 w-96">
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              {outline.length === 1 ? "1 turn" : `${outline.length} turns`}
              {hasEarlier ? " loaded" : ""}
            </DropdownMenuLabel>
            {outline.map((turn) => (
              <DropdownMenuItem
                key={turn.messageId}
                onSelect={() => onFocus(turn.messageId)}
                className="gap-2"
              >
                <span className="w-5 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                  {turn.turn}
                </span>
                <span className="min-w-0 flex-1 truncate">{turn.title}</span>
                {turn.edits > 0 && (
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {turn.edits} edit{turn.edits === 1 ? "" : "s"}
                  </span>
                )}
                {turn.errors > 0 && (
                  <span className="shrink-0 text-xs text-destructive tabular-nums">
                    {turn.errors} error{turn.errors === 1 ? "" : "s"}
                  </span>
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <IconButton variant="ghost" size="icon-xs" label="Close search (Esc)" onClick={onClose}>
          <X />
        </IconButton>
      </div>
      <div className="flex flex-wrap items-center gap-1 px-1" role="group" aria-label="Show">
        {TRANSCRIPT_FILTERS.map((each) => (
          <button
            key={each}
            type="button"
            aria-pressed={filter === each}
            onClick={() => {
              setFilter(each)
              setCurrent(-1)
            }}
            className={cn(
              "flex items-center gap-1 rounded-full px-2 py-0.5 text-xs transition-colors",
              filter === each
                ? "bg-foreground/12 text-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {FILTER_LABELS[each]}
            {(each !== "all" || query.trim() !== "") && (
              <span className="tabular-nums text-muted-foreground">{counts[each]}</span>
            )}
          </button>
        ))}
        {hasEarlier && (
          <span className="ml-auto text-xs text-muted-foreground">
            Searches the loaded messages
          </span>
        )}
      </div>
    </div>
  )
}
