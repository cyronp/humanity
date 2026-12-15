import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  type Approval,
  parseQuestions,
  QUESTION_TOOL,
  sensitivePathNamed,
  effectiveSettingsOf,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { ArrowUpRight, CheckCheck, GitBranch, GitFork, Inbox } from "lucide-react"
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
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Kbd } from "@/components/ui/kbd"
import { Spinner } from "@/components/ui/spinner"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { projectsAtom } from "@/features/projects/atoms"
import { QuestionPanel } from "@/features/questions/QuestionPanel"
import { allSessionsAtom, decideChangeAtom, decideConfirmationAtom } from "@/features/session/atoms"
import { approvalKey, usePendingApprovals } from "@/features/telemetry/atoms"
import { describeCause } from "@/lib/errors"
import { insideTerminal, isMac, modPressed, modShortcut } from "@/lib/shortcuts"
import { ChangeCard } from "./ChangeCard.tsx"
import { ConfirmationCard } from "./ConfirmationCard.tsx"
import { decisionShortcutKey } from "./decisionShortcuts.ts"
import {
  approvalTitle,
  bulkPlan,
  FLAG_TEXT,
  type InboxThread,
  inboxThreads,
  nextIndex,
} from "./inboxTriage.ts"

export const inboxOpenAtom = Atom.make(false).pipe(Atom.keepAlive)

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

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
        className="flex max-h-[88vh] flex-col gap-3 overflow-hidden sm:max-w-4xl"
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
  const projects = useAtomValue(projectsAtom)
  const threads = inboxThreads(
    approvals,
    AsyncResult.isSuccess(sessions) ? sessions.value : [],
    AsyncResult.isSuccess(projects) ? projects.value : [],
  )
  const order = threads.flatMap((thread) => thread.approvals.map(approvalKey))
  const [focused, setFocused] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const current = Math.min(focused, Math.max(0, order.length - 1))

  useEffect(() => {
    list.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    list.current
      ?.querySelector(`[data-inbox-item="${order[current] ?? ""}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [current, order])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return
    if (isTyping(event.target)) {
      if (event.key === "Escape") {
        ;(event.target as HTMLElement).blur()
        event.preventDefault()
      }
      return
    }
    if (event.key === "j" || event.key === "k") {
      event.preventDefault()
      setFocused(nextIndex(current, order.length, event.key === "j" ? 1 : -1))
      return
    }
    const action = decisionShortcutKey(event.key)
    if (action === undefined) return
    const target = list.current?.querySelector<HTMLElement>(
      `[data-inbox-item="${order[current] ?? ""}"] [data-decide="${action}"]`,
    )
    if (target === null || target === undefined) return
    event.preventDefault()
    if (action === "comment") target.focus()
    else target.click()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3" onKeyDown={onKeyDown}>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Inbox className="size-4" />
          Waiting for you
          <span className="text-sm font-normal text-muted-foreground">
            {approvals.length} across {threads.length} thread{threads.length === 1 ? "" : "s"}
          </span>
        </DialogTitle>
        <DialogDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            <Kbd>j</Kbd> <Kbd>k</Kbd> move
          </span>
          <span>
            <Kbd>a</Kbd> allow
          </span>
          <span>
            <Kbd>d</Kbd> deny
          </span>
          <span>
            <Kbd>c</Kbd> comment
          </span>
        </DialogDescription>
      </DialogHeader>
      <div
        ref={list}
        tabIndex={-1}
        className="-mx-6 min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6 py-1 outline-none"
      >
        {threads.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            Nothing waits for you. Every thread is working or idle.
          </p>
        ) : (
          <div className="flex flex-col gap-5">
            {threads.map((thread) => (
              <ThreadSection
                key={thread.session.id}
                thread={thread}
                focusedKey={order[current]}
                onFocus={(key) => setFocused(order.indexOf(key))}
                onClose={onClose}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function ThreadSection({
  thread,
  focusedKey,
  onFocus,
  onClose,
}: {
  readonly thread: InboxThread
  readonly focusedKey: string | undefined
  readonly onFocus: (key: string) => void
  readonly onClose: () => void
}) {
  const navigate = useNavigate()
  const { session, project } = thread
  const BranchIcon = session.inWorktree ? GitFork : GitBranch
  const plan = bulkPlan(thread)
  const [confirming, setConfirming] = useState(false)
  return (
    <section aria-label={session.title} className="flex flex-col gap-2">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b pb-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {project !== undefined && <ProjectIcon project={project} className="size-3.5" />}
            {project?.name}
            <span aria-hidden>·</span>
            <BranchIcon className="size-3" />
            <span className="truncate font-mono">{session.branch}</span>
            {session.inWorktree && <span>(worktree)</span>}
          </span>
          <h3 className="truncate text-sm font-medium">{session.title}</h3>
        </div>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            onClose()
            void navigate({
              to: "/projects/$projectId/sessions/$sessionId",
              params: { projectId: session.projectId, sessionId: session.id },
            })
          }}
        >
          <ArrowUpRight />
          Jump to thread
        </Button>
        {thread.approvals.length > 1 && (
          <Button
            variant="outline"
            size="xs"
            disabled={plan.allow.length === 0}
            onClick={() => setConfirming(true)}
            title={
              plan.allow.length === 0
                ? "Every request here needs your eyes"
                : `Allow the ${plan.allow.length} plain requests of this thread`
            }
          >
            <CheckCheck />
            Allow all in thread ({plan.allow.length})
          </Button>
        )}
      </header>
      {thread.approvals.map((approval) => {
        const key = approvalKey(approval)
        return (
          <div
            key={key}
            data-inbox-item={key}
            onFocusCapture={() => onFocus(key)}
            onPointerDown={() => onFocus(key)}
            className={cn(
              "rounded-lg ring-offset-2 ring-offset-background transition-shadow",
              focusedKey === key && "ring-2 ring-ring",
            )}
          >
            <InboxItem thread={thread} approval={approval} />
          </div>
        )
      })}
      <AllowAllDialog thread={thread} plan={plan} open={confirming} onOpenChange={setConfirming} />
    </section>
  )
}

function InboxItem({
  thread,
  approval,
}: {
  readonly thread: InboxThread
  readonly approval: Approval
}) {
  if (approval._tag === "change") return <ChangeCard change={approval.change} />
  const { confirmation } = approval
  if (confirmation.toolName === QUESTION_TOOL) {
    const questions = parseQuestions(confirmation.input)
    if (questions !== undefined) {
      return <QuestionPanel confirmation={confirmation} questions={questions} autoFocus={false} />
    }
  }
  return (
    <ConfirmationCard
      confirmation={confirmation}
      projectId={thread.session.projectId}
      sensitivePath={sensitivePathNamed(
        thread.project === undefined ? [] : effectiveSettingsOf(thread.project).sensitivePaths,
        confirmation.toolName,
        confirmation.input,
        thread.session.worktreePath,
      )}
    />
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
        <ul className="max-h-40 overflow-y-auto font-mono text-xs">
          {plan.allow.map((approval) => (
            <li key={approvalKey(approval)} className="truncate">
              {approvalTitle(approval)}
            </li>
          ))}
        </ul>
        {plan.flagged.length > 0 && (
          <div className="rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">
            <p className="font-medium">Left for you to decide one by one:</p>
            <ul className="mt-1 text-xs">
              {plan.flagged.map(({ approval, reason }) => (
                <li key={approvalKey(approval)} className="truncate">
                  <span className="font-mono">{approvalTitle(approval)}</span>: {FLAG_TEXT[reason]}
                </li>
              ))}
            </ul>
          </div>
        )}
        {error !== undefined && (
          <p className="text-sm whitespace-pre-line text-destructive">{error}</p>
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

export function InboxButton({ className }: { readonly className?: string }) {
  const setOpen = useAtomSet(inboxOpenAtom)
  const count = usePendingApprovals().length
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn("relative text-muted-foreground", className)}
      aria-label={count === 0 ? "Approval inbox" : `Approval inbox: ${count} waiting`}
      title={`Approval inbox (${modShortcut("Shift+A")})`}
      onClick={() => setOpen(true)}
    >
      <Inbox />
      {count > 0 && (
        <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-warning px-1 text-[10px] leading-none font-semibold text-white">
          {count > 9 ? "9+" : count}
        </span>
      )}
    </Button>
  )
}
