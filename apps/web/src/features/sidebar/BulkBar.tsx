import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Archive, Check, FolderInput, FolderX, Power, X } from "lucide-react"
import { useEffect, useState } from "react"
import { Hinted } from "@/components/Hint"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { IconButton } from "@/components/IconButton"
import { ScrollArea } from "@/components/ui/scroll-area"
import { runsOf } from "@/features/compare/runs"
import { allSessionsAtom, endSessionAtom, setArchivedAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"
import { selectedThreadsAtom, setSidebarGroupAtom, sidebarGroupsAtom } from "./atoms.ts"
import { groupChoices } from "./sidebarGroups.ts"

type Confirming = "end" | "cleanup" | undefined

export const cleanableWorktrees = (sessions: ReadonlyArray<Session>): ReadonlyArray<Session> =>
  sessions.filter((session) => session.status === "ended" && session.inWorktree)

export function BulkBar() {
  const [selected, setSelected] = useAtom(selectedThreadsAtom)
  const all = useAtomValue(allSessionsAtom)
  const groupsResult = useAtomValue(sidebarGroupsAtom)
  const archive = useAtomSet(setArchivedAtom, { mode: "promiseExit" })
  const moveTo = useAtomSet(setSidebarGroupAtom, { mode: "promiseExit" })
  const end = useAtomSet(endSessionAtom, { mode: "promiseExit" })
  const [confirming, setConfirming] = useState<Confirming>()
  const [removeWorktrees, setRemoveWorktrees] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (selected.size === 0) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && document.querySelector('[role="dialog"]') === null) {
        setSelected(new Set())
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [selected.size, setSelected])

  if (selected.size === 0) return null
  const known = AsyncResult.isSuccess(all) ? all.value : []
  const sessions = known.filter((session) =>
    runsOf(session, known).some((run) => selected.has(run.id)),
  )
  const open = sessions.filter((session) => session.status !== "ended")
  const cleanable = cleanableWorktrees(sessions)
  const choices = groupChoices(AsyncResult.isSuccess(groupsResult) ? groupsResult.value : [])

  const runAll = async (
    targets: ReadonlyArray<Session>,
    action: (session: Session) => Promise<Exit.Exit<unknown, unknown>>,
  ) => {
    setPending(true)
    setError(undefined)
    const failures: Array<string> = []
    for (const session of targets) {
      const exit = await action(session)
      if (Exit.isFailure(exit)) failures.push(`${session.title}: ${describeCause(exit.cause)}`)
    }
    setPending(false)
    if (failures.length > 0) setError(failures.join("\n"))
    else {
      setConfirming(undefined)
      setSelected(new Set())
    }
  }

  return (
    <div
      role="toolbar"
      aria-label="Selected threads"
      className="animate-in fade-in-0 slide-in-from-bottom-2 duration-150 ease-out @container/bulk mx-2 mb-1 flex flex-col gap-1 bg-foreground/5 p-1.5 smooth-16 **:data-[slot=button]:rounded-full"
    >
      <div className="flex items-center gap-1">
        <span className="min-w-0 flex-1 pl-2.25 text-xs font-medium">
          {selected.size} thread{selected.size === 1 ? "" : "s"} selected
        </span>
        <IconButton
          variant="ghost"
          size="icon-xs"
          label="Clear the selection (Esc)"
          onClick={() => setSelected(new Set())}
        >
          <X />
        </IconButton>
      </div>
      <div className="grid justify-items-start gap-x-2 gap-y-0.5 @[14.5rem]/bulk:grid-cols-[auto_1fr]">
        <Button
          size="xs"
          variant="muted"
          disabled={pending || open.length === 0}
          onClick={() =>
            void runAll(open, (session) =>
              archive({ payload: { sessionId: session.id, archived: true } }),
            )
          }
        >
          <Archive />
          Archive
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="xs" variant="muted" disabled={pending || open.length === 0}>
              <FolderInput />
              Move to group
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-80">
            {choices.length === 0 && (
              <DropdownMenuItem disabled>
                No groups yet: make one from a thread's menu
              </DropdownMenuItem>
            )}
            {choices.map(({ group, depth }) => (
              <DropdownMenuItem
                key={group.id}
                style={{ paddingLeft: `${0.5 + depth * 0.875}rem` }}
                onSelect={() =>
                  void runAll(open, (session) =>
                    moveTo({ payload: { sessionId: session.id, groupId: group.id } }),
                  )
                }
              >
                {group.name}
                {open.every((session) => session.sidebarGroupId === group.id) && (
                  <Check className="ml-auto" />
                )}
              </DropdownMenuItem>
            ))}
            {choices.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() =>
                    void runAll(open, (session) =>
                      moveTo({ payload: { sessionId: session.id, groupId: null } }),
                    )
                  }
                >
                  Take out of their groups
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button
          size="xs"
          variant="muted"
          disabled={pending || open.length === 0}
          onClick={() => {
            setRemoveWorktrees(false)
            setConfirming("end")
          }}
        >
          <Power />
          End
        </Button>
        <Hinted hint={cleanable.length === 0 ? "Only for ended threads with a worktree" : null}>
          <Button
            size="xs"
            variant="muted"
            disabled={pending || cleanable.length === 0}
            onClick={() => setConfirming("cleanup")}
          >
            <FolderX />
            Clean up worktrees
          </Button>
        </Hinted>
      </div>
      {error !== undefined && confirming === undefined && (
        <p role="alert" className="text-xs whitespace-pre-line text-destructive">
          {error}
        </p>
      )}
      <AlertDialog
        open={confirming !== undefined}
        onOpenChange={(next) => !next && setConfirming(undefined)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirming === "end"
                ? `End ${open.length} thread${open.length === 1 ? "" : "s"}?`
                : `Delete ${cleanable.length} worktree${cleanable.length === 1 ? "" : "s"}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirming === "end"
                ? "Their agents stop and their terminals close. Their branches are kept."
                : "The worktree folders of these ended threads are deleted, with any uncommitted changes in them. Their branches and conversations are kept."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ScrollArea className="well smooth-16" viewportClassName="max-h-40">
            <ul className="px-3.5 py-2.5 text-2sm leading-6">
              {(confirming === "end" ? open : cleanable).map((session) => (
                <li key={session.id} className="truncate">
                  {session.title}
                </li>
              ))}
            </ul>
          </ScrollArea>
          {confirming === "end" && open.some((session) => session.inWorktree) && (
            <div className="flex items-center gap-2 px-3.75 pt-3 pb-2">
              <Checkbox
                id="bulk-end-worktrees"
                checked={removeWorktrees}
                onCheckedChange={(checked) => setRemoveWorktrees(checked === true)}
              />
              <Label
                htmlFor="bulk-end-worktrees"
                className="text-xs font-normal text-muted-foreground"
              >
                Also delete their worktrees, with any uncommitted changes in them
              </Label>
            </div>
          )}
          {error !== undefined && (
            <p
              role="alert"
              className="px-3.75 pt-2.5 pb-2 text-2sm whitespace-pre-line text-destructive"
            >
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() =>
                void (confirming === "end"
                  ? runAll(open, (session) =>
                      end({ payload: { sessionId: session.id, removeWorktree: removeWorktrees } }),
                    )
                  : runAll(cleanable, (session) =>
                      end({ payload: { sessionId: session.id, removeWorktree: true } }),
                    ))
              }
            >
              {pending && <Spinner />}
              {confirming === "end" ? "End threads" : "Delete worktrees"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
