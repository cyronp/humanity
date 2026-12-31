import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { liveToolsAtom } from "@/features/session/atoms"
import type { SessionId, ChatMessage, ToolCall } from "@humanity/contracts"
import { ChevronDown, ChevronUp, Search, X } from "lucide-react"
import { type KeyboardEvent, useEffect, useMemo, useState, type RefObject } from "react"
import { IconButton } from "@/components/IconButton"
import { Input } from "@/components/ui/input"
import {
  findPattern,
  transcriptResults,
  stepHit,
  type TranscriptFind,
  transcriptEntries,
} from "./transcriptIndex.ts"

export function TranscriptSearch({
  input,
  sessionId,
  messages,
  toolCalls,
  hasEarlier,
  onFocus,
  onClose,
}: {
  readonly input: RefObject<HTMLInputElement | null>
  readonly sessionId: SessionId
  readonly messages: ReadonlyArray<ChatMessage>
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly hasEarlier: boolean
  readonly onFocus: (target: TranscriptFind | undefined) => void
  readonly onClose: () => void
}) {
  const [query, setQuery] = useState("")
  const [index, setIndex] = useState(0)
  const live = useAtomValue(liveToolsAtom(sessionId))
  const entries = useMemo(() => {
    if (!AsyncResult.isSuccess(live)) return transcriptEntries(messages, toolCalls)
    const calls = { ...toolCalls }
    for (const [toolUseId, content] of live.value) {
      const call = calls[toolUseId]
      if (call?.status === "running")
        calls[toolUseId] = { ...call, output: { toolUseId, content, isError: false } }
    }
    return transcriptEntries(messages, calls)
  }, [messages, toolCalls, live])
  const pattern = useMemo(() => findPattern(query), [query])
  const hits = useMemo(() => transcriptResults(entries, pattern), [entries, pattern])
  const current = Math.min(index, hits.length - 1)

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [input])

  useEffect(() => {
    onFocus(pattern && current >= 0 ? { pattern, hits, current } : undefined)
  }, [current, hits, onFocus, pattern])

  const go = (direction: 1 | -1) => setIndex(stepHit(hits.length, current, direction))

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault()
      onClose()
    } else if (
      event.key === "Enter" &&
      event.target === input.current &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault()
      go(event.shiftKey ? -1 : 1)
    }
  }

  const position = !pattern
    ? ""
    : hits.length === 0
      ? "No results"
      : `${current + 1} / ${hits.length}`

  return (
    <div
      role="search"
      aria-label="Search this thread"
      className="pointer-events-auto animate-in fade-in-0 slide-in-from-top-2 duration-150 ease-out flex w-[min(24.5rem,calc(100%-2rem))] items-center gap-1 border bg-popover px-1.5 py-1 shadow-lg smooth-16 **:data-[slot=button]:rounded-full"
      onKeyDown={onKeyDown}
    >
      <Search className="ml-1.5 size-4 shrink-0 text-muted-foreground" />
      <Input
        ref={input}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setIndex(0)
        }}
        placeholder="Find in thread"
        aria-description={hasEarlier ? "Searches the loaded messages" : undefined}
        aria-label="Search this thread"
        className="h-7 min-w-0 border-0 bg-transparent px-1.5 shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
      <span className="shrink-0 px-1 text-xs text-muted-foreground tabular-nums" aria-live="polite">
        {position}
      </span>
      <IconButton
        variant="ghost"
        size="icon-xs"
        label="Previous result (Shift+Enter)"
        disabled={hits.length === 0}
        onClick={() => go(-1)}
      >
        <ChevronUp />
      </IconButton>
      <IconButton
        variant="ghost"
        size="icon-xs"
        label="Next result (Enter)"
        disabled={hits.length === 0}
        onClick={() => go(1)}
      >
        <ChevronDown />
      </IconButton>
      <IconButton variant="ghost" size="icon-xs" label="Close search (Esc)" onClick={onClose}>
        <X />
      </IconButton>
    </div>
  )
}
