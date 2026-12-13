import { useAtomSet } from "@effect/atom-react"
import { MAX_NOTES_LENGTH, type Session } from "@humanity/contracts"
import { Exit } from "effect"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { InlineError } from "@/components/InlineError"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { sessionNotesAtom, setSessionNotesAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"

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
      <div className="titlebar flex h-12 shrink-0 items-center gap-2 border-b px-3">
        <h2 className="text-sm font-medium">Notes</h2>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          Yours alone: never sent to the agent.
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
      </div>
      {typeof saving === "object" && (
        <InlineError className="border-b px-3 py-2 text-xs">{saving.error}</InlineError>
      )}
      {shown === undefined ? (
        <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
          <Spinner /> Reading your notes…
        </div>
      ) : "error" in shown ? (
        <InlineError className="p-4 text-sm">{shown.error}</InlineError>
      ) : (
        <Textarea
          value={text}
          onChange={(event) => change(event.target.value)}
          onBlur={() => void flush.current()}
          maxLength={MAX_NOTES_LENGTH}
          placeholder="To-dos, ideas, what to check before merging…"
          aria-label="Notes for this thread"
          className="min-h-0 flex-1 resize-none rounded-none border-0 p-3 font-mono text-sm shadow-none focus-visible:ring-0"
        />
      )}
    </div>
  )
}

export default NotesPanel
