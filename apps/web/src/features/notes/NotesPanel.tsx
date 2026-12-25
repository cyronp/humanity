import { useAtomSet } from "@effect/atom-react"
import { MAX_NOTES_LENGTH, type Session } from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { Eye, MessageSquareQuote, Pencil } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { InlineError } from "@/components/InlineError"
import { Checkbox } from "@/components/ui/checkbox"
import { Markdown } from "@/features/chat/Markdown"
import { PaneHeader, PaneWell } from "@/features/session/panel/Pane"
import { sendToComposer, useHasComposer } from "@/features/chat/composerBus"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { sessionNotesAtom, setSessionNotesAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"
import { useStoredFlag } from "@/features/terminal/dock"
import { noteSegments, taskCounts, toggleTask } from "./checklist.ts"

const PREVIEW_KEY = "humanity.notes.preview"

const notesMessage = (text: string, part: boolean) =>
  `${part ? "From my notes" : "My notes for this thread"}:\n\n${text.trim()}`

const SAVE_DELAY_MS = 800

type Loaded =
  | { readonly sessionId: string; readonly text: string }
  | { readonly sessionId: string; readonly error: string }

type Saving = "saved" | "unsaved" | "saving" | { readonly error: string }

export function NotesPanel({ session }: { readonly session: Session }) {
  const load = useAtomSet(sessionNotesAtom, { mode: "promiseExit" })
  const save = useAtomSet(setSessionNotesAtom, { mode: "promiseExit" })
  const [loaded, setLoaded] = useState<Loaded>()
  const [text, setText] = useState("")
  const [saving, setSaving] = useState<Saving>("saved")
  const pending = useRef<{ readonly sessionId: string; readonly text: string } | undefined>(
    undefined,
  )
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const sessionId = session.id
  const [preview, setPreview] = useStoredFlag(PREVIEW_KEY, false)
  const field = useRef<HTMLTextAreaElement>(null)
  const hasComposer = useHasComposer(sessionId)
  const counts = taskCounts(text)

  const sendToChat = () => {
    const element = field.current
    const selected =
      !preview && element !== null && element.selectionStart !== element.selectionEnd
        ? text.slice(element.selectionStart, element.selectionEnd)
        : ""
    const part = selected.trim() !== ""
    const body = part ? selected : text
    if (body.trim() === "") return
    sendToComposer(sessionId, notesMessage(body, part))
  }

  const flush = useRef(async () => {})
  useLayoutEffect(() => {
    flush.current = async () => {
      clearTimeout(timer.current)
      const next = pending.current
      if (next === undefined) return
      pending.current = undefined
      setSaving("saving")
      const exit = await save({
        payload: { sessionId: next.sessionId as Session["id"], text: next.text },
      })
      if (pending.current !== undefined) return
      setSaving(Exit.isSuccess(exit) ? "saved" : { error: describeCause(exit.cause) })
    }
  })

  useEffect(() => {
    let current = true
    void load({ payload: { sessionId } }).then((exit) => {
      if (!current) return
      if (Exit.isSuccess(exit)) {
        setLoaded({ sessionId, text: exit.value.text })
        setText(exit.value.text)
      } else {
        setLoaded({ sessionId, error: describeCause(exit.cause) })
      }
    })
    return () => {
      current = false
      void flush.current()
    }
  }, [load, sessionId])

  const change = (next: string) => {
    setText(next)
    setSaving("unsaved")
    pending.current = { sessionId, text: next }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush.current(), SAVE_DELAY_MS)
  }

  const shown = loaded?.sessionId === sessionId ? loaded : undefined

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PaneHeader className="gap-2">
        <h2 className="font-medium">Notes</h2>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {counts.total > 0
            ? `${counts.done} of ${counts.total} done`
            : "Yours alone: the agent never reads them."}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground" role="status">
          {saving === "saving"
            ? "Saving…"
            : saving === "unsaved"
              ? "Unsaved"
              : saving === "saved"
                ? ""
                : null}
        </span>
        {hasComposer && (
          <IconButton
            variant="ghost"
            size="icon-sm"
            label="Send to chat"
            tooltip="Send to chat: your notes, or the text selected"
            disabled={text.trim() === ""}
            onClick={sendToChat}
          >
            <MessageSquareQuote />
          </IconButton>
        )}
        <IconButton
          variant="ghost"
          size="icon-sm"
          label={preview ? "Edit notes" : "Preview notes"}
          aria-pressed={preview}
          onClick={() => setPreview(!preview)}
        >
          {preview ? <Pencil /> : <Eye />}
        </IconButton>
      </PaneHeader>
      <PaneWell>
        {typeof saving === "object" && (
          <InlineError className="border-b px-3 py-2 text-xs">{saving.error}</InlineError>
        )}
        {shown === undefined ? (
          <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
            <Spinner /> Reading your notes…
          </div>
        ) : "error" in shown ? (
          <InlineError className="p-4 text-sm">{shown.error}</InlineError>
        ) : preview ? (
          <NotesPreview text={text} onToggle={(line) => change(toggleTask(text, line))} />
        ) : (
          <Textarea
            ref={field}
            value={text}
            onChange={(event) => change(event.target.value)}
            onBlur={() => void flush.current()}
            maxLength={MAX_NOTES_LENGTH}
            placeholder="To-dos, ideas, what to check before merging…"
            aria-label="Notes for this thread"
            className="min-h-0 flex-1 resize-none rounded-none border-0 p-3 text-sm shadow-none focus-visible:ring-0"
          />
        )}
      </PaneWell>
    </div>
  )
}

function NotesPreview({
  text,
  onToggle,
}: {
  readonly text: string
  readonly onToggle: (line: number) => void
}) {
  const segments = noteSegments(text)
  if (segments.length === 0) {
    return <p className="p-4 text-sm text-muted-foreground">Nothing written yet.</p>
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-3">
      {segments.map((segment) =>
        segment.kind === "text" ? (
          <Markdown key={`text-${segment.text}`} text={segment.text} />
        ) : (
          <label
            key={`task-${segment.line}`}
            className="flex items-start gap-2 rounded-sm py-0.5 text-sm hover:bg-muted/50"
            style={{ paddingLeft: `${segment.indent * 0.5}rem` }}
          >
            <Checkbox
              checked={segment.done}
              onCheckedChange={() => onToggle(segment.line)}
              className="mt-0.5"
            />
            <div
              className={cn("min-w-0 flex-1", segment.done && "text-muted-foreground line-through")}
            >
              <Markdown text={segment.text} />
            </div>
          </label>
        ),
      )}
    </div>
  )
}

export default NotesPanel
