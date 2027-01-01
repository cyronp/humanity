import { useAtomSet } from "@effect/atom-react"
import { MAX_NOTES_LENGTH, type Session } from "@humanity/contracts"
import { Exit } from "effect"
import { Brain, Copy, Ellipsis, FileText, ListChecks } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Hint } from "@/components/Hint"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { KeepRequest } from "@/features/keep/atoms"
import { KeepCard } from "@/features/keep/KeepCard"
import { useKeepKinds } from "@/features/keep/KeepButton"
import { copyToClipboard } from "@/lib/clipboard"
import { PaneFooter, PaneHeader, PaneWell } from "@/features/session/panel/Pane"
import { sendToComposer, useHasComposer } from "@/features/chat/composerBus"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { sessionNotesAtom, setSessionNotesAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"
import { useStoredFlag } from "@/features/terminal/dock"
import { taskCounts } from "./checklist.ts"
import { NotesList } from "./NotesList.tsx"

const PLAIN_KEY = "humanity.notes.plain"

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
  const [plain, setPlain] = useStoredFlag(PLAIN_KEY, false)
  /** Where something was added last. */
  const [added, setAdded] = useState<string>()
  const well = useRef<HTMLDivElement>(null)
  const hasComposer = useHasComposer(sessionId)
  // The menu takes the focus, so what was selected is read before it opens.
  const picked = useRef("")
  const counts = taskCounts(text)

  const selection = () => {
    const field = document.activeElement
    return field instanceof HTMLTextAreaElement && well.current?.contains(field) === true
      ? field.value.slice(field.selectionStart, field.selectionEnd)
      : ""
  }

  const sendToChat = () => {
    const selected = selection()
    const part = selected.trim() !== ""
    const body = part ? selected : text
    if (body.trim() === "") return
    setAdded(sendToComposer(sessionId, notesMessage(body, part)) ? "your message" : undefined)
  }

  const kinds = useKeepKinds(session).filter((kind) => kind !== "bookmark")
  const [keeping, setKeeping] = useState<KeepRequest>()
  const keep = () =>
    setKeeping({ text: picked.current.trim() === "" ? text : picked.current, rule: session })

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
    if (next.length > MAX_NOTES_LENGTH && next.length > text.length) return
    setText(next)
    setAdded(undefined)
    setSaving("unsaved")
    pending.current = { sessionId, text: next }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush.current(), SAVE_DELAY_MS)
  }

  const shown = loaded?.sessionId === sessionId ? loaded : undefined

  const ready = shown !== undefined && !("error" in shown)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PaneHeader className="gap-2">
        <h2 className="font-medium">Notes</h2>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {counts.total > 0 && `${counts.done} of ${counts.total} done`}
        </span>
        <DropdownMenu>
          <Hint label="More">
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="More for the notes"
                onPointerDown={() => (picked.current = selection())}
                onKeyDown={() => (picked.current = "")}
                className="text-muted-foreground"
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem disabled={!ready} onSelect={() => setPlain(!plain)}>
              {plain ? <ListChecks /> : <FileText />}
              {plain ? "Write as a list" : "Write as plain text"}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={text.trim() === ""}
              onSelect={() => void copyToClipboard(text)}
            >
              <Copy />
              Copy all
            </DropdownMenuItem>
            {kinds.length > 0 && (
              <DropdownMenuItem disabled={text.trim() === ""} onSelect={keep}>
                <Brain />
                Keep as a rule
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </PaneHeader>
      {keeping !== undefined && (
        <KeepCard
          key={keeping.text}
          request={keeping}
          kinds={kinds}
          onDone={(written) => {
            setKeeping(undefined)
            if (written !== undefined) setAdded(written.files.join(" and "))
          }}
          className="mx-1.5 mb-1.5"
        />
      )}
      <PaneWell ref={well}>
        {typeof saving === "object" && (
          <InlineError className="border-b px-3.5 py-2 text-2sm">{saving.error}</InlineError>
        )}
        {shown === undefined ? (
          <div className="flex items-center gap-2 px-3.5 py-3 text-2sm text-muted-foreground">
            <Spinner /> Reading your notes…
          </div>
        ) : "error" in shown ? (
          <InlineError className="px-3.5 py-3 text-2sm">{shown.error}</InlineError>
        ) : plain ? (
          <Textarea
            value={text}
            onChange={(event) => change(event.target.value)}
            onBlur={() => void flush.current()}
            maxLength={MAX_NOTES_LENGTH}
            placeholder="To-dos, ideas, what to check before merging…"
            aria-label="Notes for this thread"
            className="min-h-0 flex-1 resize-none rounded-none border-0 bg-transparent px-3.5 py-3 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
        ) : (
          <NotesList
            key={sessionId}
            text={text}
            onChange={change}
            onLeave={() => void flush.current()}
          />
        )}
      </PaneWell>
      <PaneFooter>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" role="status">
          {saving === "saving"
            ? "Saving…"
            : saving === "unsaved"
              ? "Not saved yet"
              : typeof saving === "object"
                ? "Not saved"
                : added === undefined
                  ? "Only you see these"
                  : `Added to ${added}`}
        </span>
        {hasComposer && (
          <Hint label="Your notes, or the text selected">
            <Button
              size="sm"
              disabled={text.trim() === ""}
              onMouseDown={(event) => {
                if (selection() !== "") event.preventDefault()
              }}
              onClick={sendToChat}
            >
              Add to my message
            </Button>
          </Hint>
        )}
      </PaneFooter>
    </div>
  )
}

export default NotesPanel
