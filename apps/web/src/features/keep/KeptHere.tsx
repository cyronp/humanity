import { type KeepSuggestion, suggestedIdIn, type ToolCall } from "@humanity/contracts"
import { cn } from "cn"
import { useCallback, useEffect, useRef, useState } from "react"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { appPanel } from "@/features/layout/appPanelState"
import { useMessageScroller } from "@/components/ui/message-scroller"
import { useChatThread } from "@/features/chat/chatThread"
import { removeBookmarkAtom } from "@/features/library/atoms"
import { removeArchitectureDecisionAtom, removeMemoryAtom } from "@/features/memory/atoms"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { closeKeep, type KeepRequest, useOpenKeep, useThreadKeeps } from "./atoms.ts"
import { useKeepKinds } from "./KeepButton.tsx"
import { KEEP_ICONS, KeepCard } from "./KeepCard.tsx"
import { type Kept, keptFrom } from "./keeping.ts"

const NONE: ReadonlyArray<Kept> = []

const ARRIVES =
  "h-auto min-w-0 overflow-clip transition-[height,opacity] duration-200 ease-out [interpolate-size:allow-keywords] [overflow-clip-margin:0.5rem] starting:h-0 starting:opacity-0"

/** Under a message: the card open for it, what was kept from it, and what might be worth it. */
export function KeptHere({
  place,
  className,
}: {
  readonly place: string
  readonly className?: string
}) {
  const kinds = useKeepKinds(useChatThread())
  const show = useShowInChat()
  const { byMessage } = useThreadKeeps()
  const open = useOpenKeep(place)
  const kept = byMessage.get(place) ?? NONE
  const shows = open !== undefined && kinds.length > 0
  const [touched, setTouched] = useState(false)
  if (shows && !touched) setTouched(true)
  if (!shows && kept.length === 0) return null
  return (
    <div className={cn("flex min-w-0 flex-col gap-2 pt-2", className)}>
      {kept.map((each) => (
        <div key={idOf(each)} className={cn("min-w-0", touched && ARRIVES)}>
          <KeptItem kept={each} />
        </div>
      ))}
      {shows && (
        <KeepCard
          key={open.text}
          request={open}
          kinds={open.bookmark === undefined ? kinds.filter((each) => each !== "bookmark") : kinds}
          {...(open.kind === undefined ? {} : { kind: open.kind })}
          show={show}
          onDone={() => closeKeep(place)}
          className={ARRIVES}
        />
      )}
    </div>
  )
}

/** What an agent suggested keeping, answered where it said so. */
export function SuggestedKeep({
  suggestion,
  call,
}: {
  readonly suggestion: KeepSuggestion
  readonly call: ToolCall | undefined
}) {
  const { saved, refresh } = useThreadKeeps()
  const id = call?.status === "succeeded" ? suggestedIdIn(call.output?.content ?? "") : undefined
  const kept = id === undefined ? undefined : keptFrom(id, saved)
  const looked = useRef<string>(undefined)
  useEffect(() => {
    if (id === undefined || kept !== undefined || looked.current === id) return
    looked.current = id
    refresh()
  }, [id, kept, refresh])
  if (kept === undefined) return null
  return <KeptItem kept={kept} kind={suggestion.kind} />
}

/** Moves the chat to a card. Going to its message first stops the chat from following its end. */
const useShowInChat = () => {
  const { scrollToMessage } = useMessageScroller()
  return useCallback(
    (card: HTMLElement) => {
      const item = card.closest<HTMLElement>("[data-message-id]")?.dataset["messageId"]
      if (item !== undefined) scrollToMessage(item, { behavior: "auto", align: "nearest" })
      card.scrollIntoView({ block: "nearest" })
    },
    [scrollToMessage],
  )
}

const idOf = (kept: Kept): string =>
  kept.kind === "decision"
    ? kept.decision.id
    : kept.kind === "bookmark"
      ? kept.bookmark.id
      : kept.memory.id

const RECEIPT: Readonly<Record<Exclude<Kept["kind"], "suggested">, string>> = {
  rule: "Kept for new threads",
  decision: "Decision kept",
  bookmark: "Bookmarked",
}

function KeptItem({ kept, kind }: { readonly kept: Kept; readonly kind?: KeepSuggestion["kind"] }) {
  const [editing, setEditing] = useState(false)
  const show = useShowInChat()
  const done = () => setEditing(false)
  if (kept.kind === "suggested") {
    const { memory } = kept
    return (
      <KeepCard
        request={{ projectId: memory.projectId, text: memory.statement, source: memory.source }}
        kinds={memory.projectId === null ? ["rule"] : ["rule", "decision"]}
        kind={kind ?? (memory.category === "decision" ? "decision" : "rule")}
        memory={memory}
        show={show}
        onDone={done}
      />
    )
  }
  return editing ? (
    <div className={ARRIVES}>
      <EditKept kept={kept} show={show} onDone={done} />
    </div>
  ) : (
    <Receipt kept={kept} onEdit={() => setEditing(true)} />
  )
}

export function EditKept({
  kept,
  show,
  onDone,
}: {
  readonly kept: Exclude<Kept, { readonly kind: "suggested" }>
  readonly show?: (card: HTMLElement) => void
  readonly onDone: () => void
}) {
  if (kept.kind === "rule") {
    const { memory } = kept
    return (
      <KeepCard
        request={{ projectId: memory.projectId, text: memory.statement, source: memory.source }}
        kinds={["rule"]}
        memory={memory}
        show={show}
        onDone={onDone}
      />
    )
  }
  if (kept.kind === "decision") {
    const { decision } = kept
    return (
      <KeepCard
        request={{ projectId: decision.projectId, text: decision.title, source: decision.source }}
        kinds={["decision"]}
        decision={decision}
        show={show}
        onDone={onDone}
      />
    )
  }
  const { sessionId, kind, targetId, messageId, title, note, projectId, threadTitle } =
    kept.bookmark
  const request: KeepRequest = {
    projectId,
    text: title,
    source: { kind: "message", sessionId, messageId, label: threadTitle.slice(0, 300) },
    bookmark: { sessionId, kind, targetId, messageId, title },
  }
  return <KeepCard request={request} kinds={["bookmark"]} note={note} show={show} onDone={onDone} />
}

function Receipt({
  kept,
  onEdit,
}: {
  readonly kept: Exclude<Kept, { readonly kind: "suggested" }>
  readonly onEdit: () => void
}) {
  const dropMemory = useAction(removeMemoryAtom)
  const dropDecision = useAction(removeArchitectureDecisionAtom)
  const dropBookmark = useAction(removeBookmarkAtom)
  const pending = dropMemory.pending || dropDecision.pending || dropBookmark.pending
  const error = dropMemory.error ?? dropDecision.error ?? dropBookmark.error
  const text =
    kept.kind === "rule"
      ? kept.memory.statement
      : kept.kind === "decision"
        ? kept.decision.title
        : kept.bookmark.title
  const remove = async () => {
    if (kept.kind === "bookmark") {
      await dropBookmark.run({
        payload: { id: kept.bookmark.id },
        reactivityKeys: [keys.bookmarks],
      })
      return
    }
    const memoryId = kept.kind === "rule" ? kept.memory.id : kept.decision.memoryId
    if (kept.kind === "decision") {
      await dropDecision.run({
        payload: { id: kept.decision.id },
        reactivityKeys: [keys.memory],
      })
    }
    if (memoryId !== null) {
      await dropMemory.run({ payload: { id: memoryId }, reactivityKeys: [keys.memory] })
    }
  }
  return (
    <div className="group/kept flex min-w-0 flex-col">
      <div className="flex h-6 min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <span aria-hidden className="flex shrink-0">
          {KEEP_ICONS[kept.kind]}
        </span>
        <span className="shrink-0">{RECEIPT[kept.kind]}</span>
        <span className="min-w-0 truncate text-foreground/80" title={text}>
          {text}
        </span>
        <span className="flex shrink-0 items-center opacity-0 transition-opacity group-focus-within/kept:opacity-100 group-hover/kept:opacity-100 pointer-coarse:opacity-100">
          <Button size="xs" variant="muted" disabled={pending} onClick={onEdit}>
            Edit
          </Button>
          <Button size="xs" variant="muted" disabled={pending} onClick={() => void remove()}>
            Remove
          </Button>
          {kept.kind === "bookmark" && (
            <Button size="xs" variant="muted" onClick={() => appPanel.show({ kind: "bookmarks" })}>
              See all
            </Button>
          )}
        </span>
      </div>
      {error !== undefined && <InlineError>{error}</InlineError>}
    </div>
  )
}
