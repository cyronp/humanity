import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import type { Approval } from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { ArrowUpRight, ChevronLeft, ChevronRight, GitBranch, GitFork, Inbox, X } from "lucide-react"
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { IconButton } from "@/components/IconButton"
import { LivingMark } from "@/components/brand/LivingMark"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Kbd } from "@/components/ui/kbd"
import { Spinner } from "@/components/ui/spinner"
import { ScrollArea } from "@/components/ui/scroll-area"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { threadProjectsAtom } from "@/features/projects/atoms"
import { allSessionsAtom, decideChangeAtom, decideConfirmationAtom } from "@/features/session/atoms"
import { approvalKey, usePendingApprovals } from "@/features/telemetry/atoms"
import { describeCause } from "@/lib/errors"
import { insideTerminal, isMac, modPressed, modShortcut } from "@/lib/shortcuts"
import { decisionShortcutKey, stillTyping } from "./decisionShortcuts.ts"
import {
  approvalTitle,
  bulkPlan,
  FLAG_TEXT,
  type InboxThread,
  inboxThreads,
  nextIndex,
  positionOf,
  type RequestKind,
  requestLine,
  type Selection,
} from "./inboxTriage.ts"
import { RequestView } from "./RequestView.tsx"
import { Tray, TrayWell } from "./Tray.tsx"

export const inboxOpenAtom = Atom.make(false).pipe(Atom.keepAlive)

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["TEXTAREA", "SELECT"].includes(target.tagName) ||
    (target instanceof HTMLInputElement && !["radio", "checkbox"].includes(target.type)))

interface InboxKeys {
  readonly allow: string
  readonly deny: string
  readonly comment: string
}

const REQUEST_KEYS: InboxKeys = { allow: "allow", deny: "deny", comment: "note" }

const KEYS: Readonly<Record<RequestKind, InboxKeys | undefined>> = {
  change: REQUEST_KEYS,
  command: REQUEST_KEYS,
  tool: REQUEST_KEYS,
  question: undefined,
  plan: { allow: "start", deny: "keep planning", comment: "note" },
}

export const isInboxShortcut = (
  event: Pick<KeyboardEvent, "key" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey">,
  mac: boolean,
) => event.key.toLowerCase() === "a" && event.shiftKey && !event.altKey && modPressed(event, mac)

export function ApprovalInbox() {
  const [open, setOpen] = useAtom(inboxOpenAtom)
  const approvals = usePendingApprovals()
  const count = approvals.length

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!isInboxShortcut(event, isMac()) || insideTerminal(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      setOpen((current) => !current)
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [setOpen])

  const commands = useMemo(
    (): ReadonlyArray<PaletteCommand> => [
      {
        id: "approvals.inbox",
        title: "Open the approval inbox",
        group: "General",
        detail: count === 0 ? "Nothing waits" : `${count} waiting`,
        shortcut: modShortcut("Shift+A"),
        keywords: ["approve", "allow", "deny", "review", "waiting", "requests", "inbox"],
        run: () => setOpen(true),
      },
    ],
    [count, setOpen],
  )
  usePaletteCommands("approval-inbox", commands)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="bg-background/80 supports-backdrop-filter:backdrop-blur-sm"
        className="top-[calc(var(--titlebar-height)+10svh)] block max-h-[calc(90svh-var(--titlebar-height))] translate-y-0 border-0 bg-transparent p-1 pb-3 scrollbar-thin sm:max-w-162"
        onEscapeKeyDown={(event) => {
          if (isTyping(event.target)) event.preventDefault()
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
        }}
      >
        {open && <InboxBody approvals={approvals} onClose={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function InboxBody({
  approvals,
  onClose,
}: {
  readonly approvals: ReadonlyArray<Approval>
  readonly onClose: () => void
}) {
  const sessions = useAtomValue(allSessionsAtom)
  const projects = useAtomValue(threadProjectsAtom)
  const threads = inboxThreads(
    approvals,
    AsyncResult.isSuccess(sessions) ? sessions.value : [],
    AsyncResult.isSuccess(projects) ? projects.value : [],
  )
  const entries = threads.flatMap((thread) =>
    thread.approvals.map((approval) => ({ thread, approval, key: approvalKey(approval) })),
  )
  const [selection, setSelection] = useState<Selection>({ key: undefined, index: 0 })
  const root = useRef<HTMLDivElement>(null)
  const at = positionOf(
    entries.map((entry) => entry.key),
    selection,
  )
  const selected = entries[at]
  const selectedKey = selected?.key
  const keys = selected === undefined ? undefined : KEYS[requestLine(selected.approval).kind]
  if (selectedKey !== undefined && (selection.key !== selectedKey || selection.index !== at))
    setSelection({ key: selectedKey, index: at })

  useEffect(() => {
    if (root.current?.contains(document.activeElement) === false)
      root.current.focus({ preventScroll: true })
  }, [selectedKey])

  const move = (step: 1 | -1) => {
    const index = nextIndex(at, entries.length, step)
    setSelection({ key: entries[index]?.key, index })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return
    // Menus and the "allow all" dialog sit outside this element but still bubble through React.
    if (!event.currentTarget.contains(event.target as Node)) return
    if (isTyping(event.target)) {
      if (event.key === "Escape") {
        root.current?.focus({ preventScroll: true })
        event.preventDefault()
      }
      return
    }
    if (event.key === "j" || event.key === "k") {
      event.preventDefault()
      move(event.key === "j" ? 1 : -1)
      return
    }
    const action = decisionShortcutKey(event.key)
    if (stillTyping(event) || action === undefined || event.repeat) return
    const target = event.currentTarget.querySelector<HTMLElement>(`[data-decide="${action}"]`)
    if (target === null) return
    event.preventDefault()
    if (action === "comment") target.focus()
    else target.click()
  }

  return (
    <div ref={root} tabIndex={-1} className="outline-none" onKeyDown={onKeyDown}>
      {selected === undefined ? (
        <Tray>
          <TrayWell className="relative flex flex-col items-center gap-4 px-6 py-12 text-center">
            <LivingMark size={64} />
            <div className="flex flex-col gap-1">
              <DialogTitle className="font-medium">Nothing waits for you</DialogTitle>
              <DialogDescription className="text-2sm">
                Every thread is working or idle.
              </DialogDescription>
            </div>
            <div className="absolute top-1.5 right-1.5">
              <CloseButton />
            </div>
          </TrayWell>
        </Tray>
      ) : (
        <>
          <RequestHeader thread={selected.thread} onClose={onClose} />
          <div className="relative">
            {[2, 1].map(
              (depth) =>
                entries.length > depth && (
                  <div
                    key={depth}
                    aria-hidden="true"
                    className={cn(
                      "tray absolute h-15 border smooth-25",
                      depth === 1
                        ? "inset-x-3.5 -bottom-2 opacity-70"
                        : "inset-x-7 -bottom-4 opacity-40",
                    )}
                  />
                ),
            )}
            <div className="relative">
              <RequestView
                key={selected.key}
                approval={selected.approval}
                session={selected.thread.session}
                project={selected.thread.project}
              />
            </div>
          </div>
          <footer className="flex items-center gap-0.5 px-1 pt-7 text-2sm text-muted-foreground">
            <IconButton
              variant="muted"
              size="icon-sm"
              label="Previous request"
              disabled={at === 0}
              onClick={() => move(-1)}
            >
              <ChevronLeft />
            </IconButton>
            <span className="min-w-11 text-center tabular-nums" aria-live="polite">
              {at + 1} of {entries.length}
            </span>
            <IconButton
              variant="muted"
              size="icon-sm"
              label="Next request"
              disabled={at === entries.length - 1}
              onClick={() => move(1)}
            >
              <ChevronRight />
            </IconButton>
            <span className="ml-auto hidden items-center gap-3 text-xs sm:flex">
              <span>
                <Kbd>J</Kbd> <Kbd>K</Kbd> move
              </span>
              {keys !== undefined && (
                <>
                  <span>
                    <Kbd>A</Kbd> {keys.allow}
                  </span>
                  <span>
                    <Kbd>D</Kbd> {keys.deny}
                  </span>
                  <span>
                    <Kbd>C</Kbd> {keys.comment}
                  </span>
                </>
              )}
            </span>
          </footer>
        </>
      )}
    </div>
  )
}

function CloseButton() {
  return (
    <DialogClose asChild>
      <Button variant="muted" size="icon-sm" aria-label="Close" title="Close">
        <X />
      </Button>
    </DialogClose>
  )
}

function RequestHeader({
  thread,
  onClose,
}: {
  readonly thread: InboxThread
  readonly onClose: () => void
}) {
  const navigate = useNavigate()
  const { session, project } = thread
  const BranchIcon = session.inWorktree ? GitFork : GitBranch
  const plan = bulkPlan(thread)
  const [confirming, setConfirming] = useState(false)
  return (
    <header className="flex items-center gap-1 pr-1 pb-3 pl-3">
      <div className="min-w-0 flex-1">
        <DialogTitle className="truncate text-sm leading-5 font-medium">
          {session.title}
        </DialogTitle>
        <DialogDescription className="flex min-w-0 items-center gap-1.5 text-xs">
          {project !== undefined && (
            <span className="flex shrink-0" title={project.name}>
              <ProjectIcon project={project} className="size-3.5" />
              <span className="sr-only">{project.name}</span>
            </span>
          )}
          <BranchIcon aria-hidden="true" className="size-3 shrink-0" />
          <span
            className="truncate font-mono"
            title={session.inWorktree ? `${session.branch} (worktree)` : session.branch}
          >
            {session.branch}
          </span>
          {session.inWorktree && <span className="sr-only">(worktree)</span>}
        </DialogDescription>
      </div>
      {plan.allow.length > 1 && (
        <Button
          variant="muted"
          size="sm"
          title={`Allow the ${plan.allow.length} ordinary requests of this thread`}
          onClick={() => setConfirming(true)}
        >
          {plan.allow.length === 2 ? "Allow both" : `Allow all ${plan.allow.length}`}
        </Button>
      )}
      <IconButton
        variant="muted"
        size="icon-sm"
        label="Open thread"
        onClick={() => {
          onClose()
          void navigate({
            to: "/projects/$projectId/sessions/$sessionId",
            params: { projectId: session.projectId, sessionId: session.id },
          })
        }}
      >
        <ArrowUpRight />
      </IconButton>
      <CloseButton />
      <AllowAllDialog thread={thread} plan={plan} open={confirming} onOpenChange={setConfirming} />
    </header>
  )
}

function AllowAllDialog({
  thread,
  plan,
  open,
  onOpenChange,
}: {
  readonly thread: InboxThread
  readonly plan: ReturnType<typeof bulkPlan>
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}) {
  const decideChange = useAtomSet(decideChangeAtom, { mode: "promiseExit" })
  const decideConfirmation = useAtomSet(decideConfirmationAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()

  const allowAll = async () => {
    setPending(true)
    setError(undefined)
    const failures: Array<string> = []
    for (const approval of plan.allow) {
      const exit: Exit.Exit<unknown, unknown> =
        approval._tag === "change"
          ? await decideChange({ payload: { changeId: approval.change.id, decision: "allow" } })
          : await decideConfirmation({
              payload: { confirmationId: approval.confirmation.id, decision: "allow" },
            })
      if (Exit.isFailure(exit)) failures.push(describeCause(exit.cause))
    }
    setPending(false)
    if (failures.length > 0) setError(failures.join("\n"))
    else onOpenChange(false)
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Allow {plan.allow.length} request{plan.allow.length === 1 ? "" : "s"} in “
            {thread.session.title}”?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Each is allowed once, as if you clicked Allow on it.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ScrollArea className="well smooth-16" viewportClassName="max-h-40">
          <ul className="px-3.5 py-2.5 font-mono text-xs leading-5">
            {plan.allow.map((approval) => (
              <li key={approvalKey(approval)} className="truncate">
                {approvalTitle(approval)}
              </li>
            ))}
          </ul>
        </ScrollArea>
        {plan.flagged.length > 0 && (
          <div className="px-3.75 pt-2.5 pb-1.5 text-xs">
            <p className="text-warning">Left for you to decide one by one:</p>
            <ul className="pt-0.5 leading-5 text-muted-foreground">
              {plan.flagged.map(({ approval, reason }) => (
                <li key={approvalKey(approval)} className="truncate">
                  <span className="font-mono">{approvalTitle(approval)}</span>: {FLAG_TEXT[reason]}
                </li>
              ))}
            </ul>
          </div>
        )}
        {error !== undefined && (
          <p
            role="alert"
            className="px-3.75 pt-2 pb-1.5 text-2sm whitespace-pre-line text-destructive"
          >
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button disabled={pending} onClick={() => void allowAll()}>
            {pending && <Spinner />}
            Allow {plan.allow.length}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function InboxButton() {
  const setOpen = useAtomSet(inboxOpenAtom)
  const count = usePendingApprovals().length
  if (count === 0) return null
  return (
    <Button
      variant="muted"
      size="sm"
      className="shrink-0 gap-1.5 px-2 text-xs tabular-nums"
      aria-label={`Approval inbox: ${count} waiting`}
      title={`Approval inbox (${modShortcut("Shift+A")})`}
      onClick={() => setOpen(true)}
    >
      <Inbox />
      {count > 99 ? "99+" : count}
    </Button>
  )
}
