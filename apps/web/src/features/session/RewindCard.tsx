import { useAtomSet } from "@effect/atom-react"
import {
  type ChatMessage,
  type CheckpointChange,
  type RewindPreview,
  type Session,
  plural,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { useEffect, useRef, useState } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ScrollArea } from "@/components/ui/scroll-area"
import { describeCause } from "@/lib/errors"
import { rewindAtom, rewindPreviewAtom } from "./atoms.ts"
import { glideIntoView } from "@/lib/motion"

const CHANGE_LABEL: Record<
  CheckpointChange["since"],
  { readonly word: string; readonly tone: string }
> = {
  modified: { word: "restored", tone: "text-muted-foreground" },
  deleted: { word: "brought back", tone: "text-muted-foreground" },
  added: { word: "deleted", tone: "text-destructive" },
}

export const rewindWarnings = (preview: RewindPreview): ReadonlyArray<string> => [
  ...(preview.checkpoint && preview.changed > 0 && preview.sharedCheckout
    ? [
        "This thread works in the project's checkout: other threads working there see the restored files too.",
      ]
    : []),
  ...(preview.busyTerminals > 0
    ? [
        `${plural(preview.busyTerminals, "terminal")} of this thread ${preview.busyTerminals === 1 ? "is" : "are"} running a command, which may change files again.`,
      ]
    : []),
]

/** Asks, under your message, whether to go back to before it. */
export function RewindCard({
  session,
  message,
  bottomInset,
  onClose,
  onRewound,
}: {
  readonly session: Session
  readonly message: ChatMessage
  readonly bottomInset: number
  readonly onClose: () => void
  readonly onRewound: (text: string) => void
}) {
  const loadPreview = useAtomSet(rewindPreviewAtom, { mode: "promiseExit" })
  const rewind = useAtomSet(rewindAtom, { mode: "promiseExit" })
  const [preview, setPreview] = useState<RewindPreview>()
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState<"files" | "all">()
  const card = useRef<HTMLElement>(null)
  const messageId = message.id

  useEffect(() => {
    let current = true
    void loadPreview({ payload: { sessionId: session.id, messageId } }).then((exit) => {
      if (!current) return
      if (Exit.isSuccess(exit)) setPreview(exit.value)
      else setError(describeCause(exit.cause))
    })
    return () => {
      current = false
    }
  }, [loadPreview, messageId, session.id])

  useEffect(() => card.current?.focus({ preventScroll: true }), [])
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (card.current !== null) glideIntoView(card.current, "nearest")
    })
    return () => cancelAnimationFrame(frame)
  }, [preview])

  const text = message.content._tag === "user" ? message.content.text : ""
  const busy = session.status === "running" || session.status === "waiting_for_human"

  const run = async (mode: "files" | "all") => {
    if (preview === undefined) return
    setPending(mode)
    setError(undefined)
    const exit = await rewind({
      payload: {
        sessionId: session.id,
        messageId,
        files: preview.checkpoint,
        conversation: mode === "all",
      },
    })
    setPending(undefined)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    if (mode === "all") onRewound(text)
    onClose()
  }

  const restores = preview?.checkpoint === true && preview.changed > 0
  return (
    <section
      ref={card}
      tabIndex={-1}
      aria-label="Rewind to before this message?"
      className="tray flex flex-col border p-1 outline-none smooth-20"
      style={{ scrollMarginBottom: bottomInset, scrollMarginTop: 64 }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
        onClose()
      }}
    >
      <h2 className="px-2.5 pt-2 text-sm font-medium">Rewind to before this message?</h2>
      <p className="px-2.5 pt-0.5 pb-2 text-2sm text-muted-foreground">
        The faded part is removed. Your message goes back into the box.
        {preview !== undefined && !restores && ` ${filesStay(preview)}`}
      </p>
      {preview === undefined
        ? error === undefined && (
            <p className="flex items-center gap-2 px-2.5 pb-2 text-2sm text-muted-foreground">
              <Spinner /> Comparing the files with the checkpoint…
            </p>
          )
        : restores && <RestoredFiles preview={preview} />}
      {(preview === undefined ? [] : rewindWarnings(preview)).map((warning) => (
        <p key={warning} className="px-2.5 pt-2 text-2sm text-warning">
          {warning}
        </p>
      ))}
      {busy && (
        <p className="px-2.5 pt-2 text-2sm text-warning">
          The agent is working. Stop it first, or wait until it is done.
        </p>
      )}
      {error !== undefined && (
        <p role="alert" className="px-2.5 pt-2 text-2sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-1 pt-1">
        <Button variant="muted" size="sm" className="h-8 rounded-full px-3" onClick={onClose}>
          Cancel
        </Button>
        {restores && (
          <Hint label="Restore the files and keep the messages">
            <Button
              variant="muted"
              size="sm"
              className="h-8 rounded-full px-3"
              disabled={busy || pending !== undefined}
              onClick={() => void run("files")}
            >
              {pending === "files" && <Spinner />}
              Files only
            </Button>
          </Hint>
        )}
        <Button
          size="sm"
          className="h-8 rounded-full px-3"
          disabled={busy || preview === undefined || pending !== undefined}
          onClick={() => void run("all")}
        >
          {pending === "all" && <Spinner />}
          Rewind
        </Button>
      </div>
    </section>
  )
}

const filesStay = (preview: RewindPreview): string =>
  preview.checkpoint
    ? "The files are as they were then."
    : "Humanity has no checkpoint of the files from then, so they stay as they are."

function RestoredFiles({ preview }: { readonly preview: RewindPreview }) {
  const more = preview.changed - preview.changes.length
  return (
    <ScrollArea className="well smooth-16" viewportClassName="max-h-48">
      <ul aria-label="Files that go back" className="p-1">
        {preview.changes.map((change) => (
          <li key={change.path} className="flex min-h-8 items-center gap-3 px-2.5">
            <span className="min-w-0 flex-1 truncate font-mono text-xs" title={change.path}>
              {change.path}
            </span>
            <span className={cn("shrink-0 text-xs", CHANGE_LABEL[change.since].tone)}>
              {CHANGE_LABEL[change.since].word}
            </span>
          </li>
        ))}
        {more > 0 && (
          <li className="flex min-h-8 items-center px-2.5 text-xs text-muted-foreground">
            and {more} more
          </li>
        )}
      </ul>
    </ScrollArea>
  )
}
