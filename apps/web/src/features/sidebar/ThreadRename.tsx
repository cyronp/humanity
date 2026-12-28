import { useAtom, useAtomSet } from "@effect/atom-react"
import { MAX_THREAD_TITLE, type Session } from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { type ReactNode, useRef, useState } from "react"
import { runsTitle } from "@/features/compare/runs"
import { renameRuns, useRunsOf } from "@/features/compare/useRuns"
import { renameSessionAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"
import { threadRenamingAtom } from "./atoms.ts"

export function RenamableThread({
  session,
  children,
}: {
  readonly session: Session
  readonly children: ReactNode
}) {
  const [renaming, setRenaming] = useAtom(threadRenamingAtom)
  const rename = useAtomSet(renameSessionAtom, { mode: "promiseExit" })
  const [error, setError] = useState<string>()
  const shownTitle = runsTitle(useRunsOf(session))
  if (renaming !== session.id) {
    return (
      <>
        {children}
        {error !== undefined && (
          <p role="alert" className="px-2 text-xs text-destructive">
            {error}
          </p>
        )}
      </>
    )
  }
  return (
    <ThreadTitleInput
      initial={shownTitle}
      onDone={(title) => {
        setRenaming(undefined)
        setError(undefined)
        if (title === undefined || title === shownTitle) return
        void renameRuns(session.id, title, (sessionId, name) =>
          rename({ payload: { sessionId, title: name } }),
        ).then((exit) => setError(Exit.isFailure(exit) ? describeCause(exit.cause) : undefined))
      }}
    />
  )
}

export function ThreadTitleInput({
  initial,
  onDone,
  className,
}: {
  readonly initial: string
  readonly onDone: (title: string | undefined) => void
  readonly className?: string
}) {
  const done = useRef(false)
  const finish = (title: string | undefined) => {
    if (done.current) return
    done.current = true
    const trimmed = title?.trim()
    onDone(trimmed === undefined || trimmed === "" ? undefined : trimmed)
  }
  return (
    <div
      className={cn(
        "flex h-8 items-center border border-ring bg-background px-2 smooth-12",
        className,
      )}
    >
      <input
        autoFocus
        aria-label="Thread name"
        defaultValue={initial}
        maxLength={MAX_THREAD_TITLE}
        placeholder="Name the thread"
        className="min-w-0 flex-1 bg-transparent text-2sm font-medium outline-none placeholder:font-normal placeholder:text-muted-foreground"
        onFocus={(event) => event.currentTarget.select()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault()
            finish(event.currentTarget.value)
          } else if (event.key === "Escape") {
            event.preventDefault()
            event.stopPropagation()
            finish(undefined)
          }
        }}
        onBlur={(event) => finish(event.currentTarget.value)}
      />
    </div>
  )
}
