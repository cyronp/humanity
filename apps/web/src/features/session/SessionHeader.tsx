import { useAtomSet } from "@effect/atom-react"
import { formatSpan, type Session, type TimeSpent } from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { ChevronDown, Columns3, Copy, GitFork } from "lucide-react"
import { type ReactNode, useState } from "react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useSidebar } from "@/components/ui/sidebar"
import { showCompare } from "@/features/compare/compare"
import { runsTitle } from "@/features/compare/runs"
import { renameRuns, useRunsOf } from "@/features/compare/useRuns"
import { AppHeader } from "@/features/layout/AppHeader"
import { useThreadActions } from "@/features/sidebar/ThreadMenu"
import { ThreadTitleInput } from "@/features/sidebar/ThreadRename"
import { useIsActivePane } from "@/lib/activePane"
import { useAfterClose } from "@/lib/afterClose"
import { copyToClipboard, useCopy } from "@/lib/clipboard"
import { describeCause } from "@/lib/errors"
import { renameSessionAtom, timeSpentAtom } from "./atoms.ts"

/**
 * Only the title: the sidebar and the messages already show the rest. The branch joins it while
 * the sidebar is folded, when nothing else on the screen names it.
 */
export function SessionHeader({
  session,
  actions,
}: {
  readonly session: Session
  readonly actions?: ReactNode
}) {
  const { isFloating, state } = useSidebar()
  const [renaming, setRenaming] = useState(false)
  const [error, setError] = useState<string>()
  const rename = useAtomSet(renameSessionAtom, { mode: "promiseExit" })
  const shownTitle = runsTitle(useRunsOf(session))
  const sidebarFolded = isFloating || state === "collapsed"

  const saveTitle = (title: string | undefined) => {
    setRenaming(false)
    setError(undefined)
    if (title === undefined || title === shownTitle) return
    void renameRuns(session.id, title, (sessionId, name) =>
      rename({ payload: { sessionId, title: name } }),
    ).then((exit) => setError(Exit.isFailure(exit) ? describeCause(exit.cause) : undefined))
  }

  return (
    <AppHeader actions={actions}>
      <div className="@container flex min-w-0 items-center gap-2">
        {renaming ? (
          <ThreadTitleInput
            initial={shownTitle}
            onDone={saveTitle}
            className="h-7 w-90 max-w-full"
          />
        ) : (
          <TitleMenu session={session} title={shownTitle} onRename={() => setRenaming(true)} />
        )}
        {sidebarFolded && session.branch !== "" && <BranchName branch={session.branch} />}
        {error !== undefined && (
          <p role="alert" className="min-w-0 truncate text-xs text-destructive" title={error}>
            {error}
          </p>
        )}
      </div>
    </AppHeader>
  )
}

function BranchName({ branch }: { readonly branch: string }) {
  const { copied, copy } = useCopy()
  return (
    <button
      type="button"
      onClick={() => void copy(branch)}
      title={`Copy the branch name: ${branch}`}
      className="flex h-7 min-w-0 shrink-[4] items-center gap-1.5 rounded-lg px-1.5 text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring @max-md:hidden"
    >
      <GitFork className="size-3 shrink-0" aria-hidden />
      <span className="sr-only">Branch </span>
      <span className="truncate font-mono text-xs" aria-live="polite">
        {copied ? "Copied" : branch}
      </span>
    </button>
  )
}

function TitleMenu({
  session,
  title,
  onRename,
}: {
  readonly session: Session
  readonly title: string
  readonly onRename: () => void
}) {
  const active = useIsActivePane()
  const [open, setOpen] = useState(false)
  const [time, setTime] = useState<TimeSpent>()
  const loadTime = useAtomSet(timeSpentAtom, { mode: "promiseExit" })
  const { after, onCloseAutoFocus } = useAfterClose()
  const thread = useThreadActions({ afterClose: after, onRename })

  const changeOpen = (next: boolean) => {
    setOpen(next)
    if (!next) return
    thread.clearError()
    void loadTime({ payload: { sessionId: session.id } }).then((exit) => {
      if (Exit.isSuccess(exit)) setTime(exit.value)
    })
  }

  return (
    <>
      <DropdownMenu open={open} onOpenChange={changeOpen}>
        <h1 className="flex min-w-0">
          <DropdownMenuTrigger
            title={title}
            className={cn(
              "-ml-1.5 flex h-7 min-w-0 items-center gap-1 rounded-lg px-1.5 text-sm font-semibold outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-accent",
              !active && "text-muted-foreground",
            )}
          >
            <span className="truncate">{title}</span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          </DropdownMenuTrigger>
        </h1>
        <DropdownMenuContent
          align="start"
          className="min-w-52"
          onCloseAutoFocus={onCloseAutoFocus}
          onKeyDown={(event) => thread.onKeyDown(event, session, () => setOpen(false))}
        >
          {session.branch !== "" && (
            <DropdownMenuItem onSelect={() => void copyToClipboard(session.branch)}>
              <Copy />
              Copy branch name
            </DropdownMenuItem>
          )}
          {session.groupId != null && (
            <DropdownMenuItem
              onSelect={() => after(() => showCompare(session.groupId ?? "", session.id))}
            >
              <Columns3 />
              Compare runs
            </DropdownMenuItem>
          )}
          {thread.items(session)}
          {time !== undefined && (
            <>
              <DropdownMenuSeparator />
              <p className="px-2.5 py-1.5 text-xs text-muted-foreground">
                Worked {formatSpan(time.workingMs)}, waited on you {formatSpan(time.waitingMs)}
              </p>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {thread.dialogs}
    </>
  )
}
