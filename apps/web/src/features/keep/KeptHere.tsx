import type { Bookmark } from "@humanity/contracts"
import { cn } from "cn"
import { type ReactNode, useCallback, useState } from "react"
import { InlineError } from "@/components/InlineError"
import { useMessageScroller } from "@/components/ui/message-scroller"
import { Button } from "@/components/ui/button"
import { useChatThread } from "@/features/chat/chatThread"
import { appPanel } from "@/features/layout/appPanelState"
import { removeBookmarkAtom } from "@/features/library/atoms"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import {
  closeKeep,
  useBookmarksOf,
  useOpenKeep,
  useWrittenRule,
  type WrittenRule,
} from "./atoms.ts"
import { useKeepKinds } from "./KeepButton.tsx"
import { KEEP_ICONS, KeepCard } from "./KeepCard.tsx"
import type { KeepKind } from "./keeping.ts"

const ARRIVES =
  "h-auto min-w-0 overflow-clip transition-[height,opacity] duration-200 ease-out [interpolate-size:allow-keywords] [overflow-clip-margin:0.5rem] starting:h-0 starting:opacity-0"

/** Under a message: the card open for it, and what was kept from it. */
export function KeptHere({
  place,
  className,
}: {
  readonly place: string
  readonly className?: string
}) {
  const kinds = useKeepKinds(useChatThread())
  const show = useShowInChat()
  const open = useOpenKeep(place)
  const written = useWrittenRule(place)
  const bookmarks = useBookmarksOf(place)
  const shows = open !== undefined && kinds.length > 0
  const [touched, setTouched] = useState(false)
  if (shows && !touched) setTouched(true)
  if (!shows && written === undefined && bookmarks.length === 0) return null
  return (
    <div className={cn("flex min-w-0 flex-col gap-2 pt-2", className)}>
      {bookmarks.map((bookmark) => (
        <div key={bookmark.id} className={cn("min-w-0", touched && ARRIVES)}>
          <KeptBookmark bookmark={bookmark} show={show} />
        </div>
      ))}
      {written !== undefined && (
        <div className={ARRIVES}>
          <RuleReceipt written={written} onHide={() => closeKeep(place)} />
        </div>
      )}
      {shows && (
        <KeepCard
          key={open.text}
          request={open}
          kinds={open.bookmark === undefined ? kinds.filter((each) => each !== "bookmark") : kinds}
          show={show}
          onDone={(rule) => closeKeep(place, rule)}
          className={ARRIVES}
        />
      )}
    </div>
  )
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

export function EditBookmark({
  bookmark,
  show,
  onDone,
}: {
  readonly bookmark: Bookmark
  readonly show?: (card: HTMLElement) => void
  readonly onDone: () => void
}) {
  const { sessionId, kind, targetId, messageId, title, note } = bookmark
  return (
    <KeepCard
      request={{ text: title, bookmark: { sessionId, kind, targetId, messageId, title } }}
      kinds={["bookmark"]}
      note={note}
      show={show}
      onDone={() => onDone()}
    />
  )
}

function KeptBookmark({
  bookmark,
  show,
}: {
  readonly bookmark: Bookmark
  readonly show: (card: HTMLElement) => void
}) {
  const [editing, setEditing] = useState(false)
  const drop = useAction(removeBookmarkAtom)
  if (editing) {
    return (
      <div className={ARRIVES}>
        <EditBookmark bookmark={bookmark} show={show} onDone={() => setEditing(false)} />
      </div>
    )
  }
  return (
    <div className="flex min-w-0 flex-col">
      <Receipt kind="bookmark" said="Bookmarked" text={bookmark.title}>
        <Button size="xs" variant="muted" disabled={drop.pending} onClick={() => setEditing(true)}>
          Edit
        </Button>
        <Button
          size="xs"
          variant="muted"
          disabled={drop.pending}
          onClick={() =>
            void drop.run({ payload: { id: bookmark.id }, reactivityKeys: [keys.bookmarks] })
          }
        >
          Remove
        </Button>
        <Button size="xs" variant="muted" onClick={() => appPanel.show({ kind: "bookmarks" })}>
          See all
        </Button>
      </Receipt>
      {drop.error !== undefined && <InlineError>{drop.error}</InlineError>}
    </div>
  )
}

function RuleReceipt({
  written: { rule, files },
  onHide,
}: {
  readonly written: WrittenRule
  readonly onHide: () => void
}) {
  return (
    <Receipt kind="rule" said={`Added to ${files.join(" and ")}`} text={rule}>
      <Button size="xs" variant="muted" onClick={onHide}>
        Hide
      </Button>
    </Receipt>
  )
}

function Receipt({
  kind,
  said,
  text,
  children,
}: {
  readonly kind: KeepKind
  readonly said: string
  readonly text: string
  readonly children: ReactNode
}) {
  return (
    <div className="group/kept flex h-6 min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      <span aria-hidden className="flex shrink-0">
        {KEEP_ICONS[kind]}
      </span>
      <span className="shrink-0">{said}</span>
      <span className="min-w-0 truncate text-foreground/80" title={text}>
        {text}
      </span>
      <span className="flex shrink-0 items-center opacity-0 transition-opacity group-focus-within/kept:opacity-100 group-hover/kept:opacity-100 pointer-coarse:opacity-100">
        {children}
      </span>
    </div>
  )
}
