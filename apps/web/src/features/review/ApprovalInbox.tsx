import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  type Approval,
  parseQuestions,
  plural,
  QUESTION_TOOL,
  sensitivePathNamed,
  effectiveSettingsOf,
} from "@humanity/contracts"
import { countChanges } from "@humanity/diff"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import {
  ArrowUpRight,
  CheckCheck,
  GitBranch,
  GitFork,
  Inbox,
  KeyRound,
  Lock,
  type LucideIcon,
  MessageCircleQuestionMark,
  ShieldAlert,
} from "lucide-react"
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
  type FlagReason,
  flagOf,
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
        className={cn(
          "flex flex-col gap-0 overflow-hidden p-0",
          approvals.length === 0 ? "sm:max-w-md" : "h-[min(44rem,88vh)] sm:max-w-5xl",
        )}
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
  const entries = threads.flatMap((thread) =>
    thread.approvals.map((approval) => ({ thread, approval, key: approvalKey(approval) })),
  )
  const [focused, setFocused] = useState(0)
  const list = useRef<HTMLElement>(null)
  const detail = useRef<HTMLDivElement>(null)
  const current = Math.min(focused, Math.max(0, entries.length - 1))
  const selected = entries[current]

  useEffect(() => {
    list.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    list.current
      ?.querySelector(`[data-inbox-item="${selected?.key ?? ""}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [selected?.key])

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
      setFocused(nextIndex(current, entries.length, event.key === "j" ? 1 : -1))
      return
    }
    const action = decisionShortcutKey(event.key)
    if (action === undefined) return
    const target = detail.current?.querySelector<HTMLElement>(`[data-decide="${action}"]`)
    if (target === null || target === undefined) return
    event.preventDefault()
    if (action === "comment") target.focus()
    else target.click()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      <DialogHeader className="flex-row flex-wrap items-center gap-x-3 gap-y-1 border-b py-3 pr-12 pl-4">
        <DialogTitle className="flex items-center gap-2 font-semibold">
          <Inbox className="size-4" />
          Inbox
        </DialogTitle>
        {approvals.length > 0 && (
          <>
            <span className="text-sm text-muted-foreground">
              {plural(approvals.length, "request")} in {plural(threads.length, "thread")}
            </span>
            <DialogDescription className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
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
                <Kbd>c</Kbd> note
              </span>
            </DialogDescription>
          </>
        )}
      </DialogHeader>
      {selected === undefined ? (
        <DialogDescription className="px-4 py-8 text-center text-sm">
          Nothing waits for you. Every thread is working or idle.
        </DialogDescription>
      ) : (
        <div className="flex min-h-0 flex-1">
          <nav
            ref={list}
            tabIndex={-1}
            aria-label="Requests"
            className="flex w-80 shrink-0 flex-col gap-3 overflow-y-auto border-r p-2 outline-none"
          >
            {threads.map((thread) => (
              <section key={thread.session.id} aria-label={thread.session.title}>
                <h3 className="flex items-center gap-2 px-2.5 py-1 text-xs">
                  <span className="truncate font-medium">{thread.session.title}</span>
                  <span className="ml-auto text-muted-foreground tabular-nums">
                    {thread.approvals.length}
                  </span>
                </h3>
                <ul className="flex flex-col gap-0.5">
                  {thread.approvals.map((approval) => {
                    const key = approvalKey(approval)
                    return (
                      <li key={key}>
                        <InboxListItem
                          thread={thread}
                          approval={approval}
                          itemKey={key}
                          selected={key === selected.key}
                          onSelect={() =>
                            setFocused(entries.findIndex((entry) => entry.key === key))
                          }
                        />
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </nav>
          <div ref={detail} className="flex min-w-0 flex-1 flex-col">
            <DetailHeader thread={selected.thread} onClose={onClose} />
            <InboxItem key={selected.key} thread={selected.thread} approval={selected.approval} />
          </div>
        </div>
      )}
    </div>
  )
}

const FLAG_ICON: Readonly<Record<FlagReason, LucideIcon>> = {
  question: MessageCircleQuestionMark,
  protected: Lock,
  sensitive: ShieldAlert,
  secrets: KeyRound,
}

const FLAG_LABEL: Readonly<Record<FlagReason, string>> = {
  question: "Question",
  protected: "Protected",
  sensitive: "Sensitive",
  secrets: "Secrets",
}

const summaryOf = (approval: Approval): { readonly headline: string; readonly detail: string } => {
  if (approval._tag === "change") {
    const { filePath, toolName } = approval.change
    const slash = filePath.lastIndexOf("/") + 1
    return {
      headline: `${toolName} ${filePath.slice(slash)}`,
      detail: slash === 0 ? filePath : filePath.slice(0, slash),
    }
  }
  const input = approval.confirmation.input
  if (approval.confirmation.toolName === QUESTION_TOOL) {
    const questions = parseQuestions(input) ?? []
    return {
      headline: questions[0]?.question ?? "A question for you",
      detail: plural(questions.length, "question"),
    }
  }
  const description =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>)["description"]
      : undefined
  return {
    headline:
      typeof description === "string" && description.trim() !== ""
        ? description.trim()
        : approval.confirmation.toolName,
    detail: approvalTitle(approval),
  }
}

function InboxListItem({
  thread,
  approval,
  itemKey,
  selected,
  onSelect,
}: {
  readonly thread: InboxThread
  readonly approval: Approval
  readonly itemKey: string
  readonly selected: boolean
  readonly onSelect: () => void
}) {
  const reason = flagOf(
    approval,
    thread.project === undefined ? [] : effectiveSettingsOf(thread.project).sensitivePaths,
    thread.session.worktreePath,
  )
  const { headline, detail } = summaryOf(approval)
  const FlagIcon = reason === undefined ? undefined : FLAG_ICON[reason]
  const counts = approval._tag === "change" ? countChanges(approval.change.hunks) : undefined
  return (
    <button
      type="button"
      data-inbox-item={itemKey}
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      className={cn(
        "flex w-full flex-col gap-0.5 rounded-md px-2.5 py-2 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring",
        selected && "bg-muted hover:bg-muted",
      )}
    >
      <span className="flex w-full min-w-0 items-center gap-2 text-sm">
        <span className="min-w-0 truncate">{headline}</span>
        {counts !== undefined && (
          <span className="ml-auto shrink-0 font-mono text-xs">
            <span className="text-git-added">+{counts.added}</span>{" "}
            <span className="text-git-deleted">−{counts.removed}</span>
          </span>
        )}
        {reason !== undefined && FlagIcon !== undefined && (
          <span
            className={cn(
              "flex shrink-0 items-center gap-1 text-xs",
              counts === undefined && "ml-auto",
              reason === "secrets" ? "text-destructive" : "text-muted-foreground",
            )}
          >
            <FlagIcon className="size-3" />
            {FLAG_LABEL[reason]}
          </span>
        )}
      </span>
      <span className="truncate font-mono text-xs text-muted-foreground">{detail}</span>
    </button>
  )
}

function DetailHeader({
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
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2">
      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-muted-foreground">
        {project !== undefined && <ProjectIcon project={project} className="size-3.5" />}
        {project?.name}
        <span aria-hidden>·</span>
        <BranchIcon className="size-3 shrink-0" />
        <span className="truncate font-mono">{session.branch}</span>
        {session.inWorktree && <span>(worktree)</span>}
      </span>
      <div className="flex items-center gap-1">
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
          Open thread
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
      </div>
      <AllowAllDialog thread={thread} plan={plan} open={confirming} onOpenChange={setConfirming} />
    </div>
  )
}

function InboxItem({
  thread,
  approval,
}: {
  readonly thread: InboxThread
  readonly approval: Approval
}) {
  if (approval._tag === "change") return <ChangeCard change={approval.change} layout="pane" />
  const { confirmation } = approval
  if (confirmation.toolName === QUESTION_TOOL) {
    const questions = parseQuestions(confirmation.input)
    if (questions !== undefined) {
      return (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <QuestionPanel confirmation={confirmation} questions={questions} autoFocus={false} />
        </div>
      )
    }
  }
  return (
    <ConfirmationCard
      confirmation={confirmation}
      projectId={thread.session.projectId}
      layout="pane"
      shortcuts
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
          <div className="rounded-md border bg-muted/40 p-2 text-sm">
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
  const title = `Approval inbox (${modShortcut("Shift+A")})`
  if (count === 0) {
    return (
      <Button
        variant="muted"
        size="icon"
        className={className}
        aria-label="Approval inbox"
        title={title}
        onClick={() => setOpen(true)}
      >
        <Inbox />
      </Button>
    )
  }
  return (
    <Button
      variant="secondary"
      size="xs"
      className={cn("h-8 gap-1.5 px-2 font-medium tabular-nums", className)}
      aria-label={`Approval inbox: ${count} waiting`}
      title={title}
      onClick={() => setOpen(true)}
    >
      <Inbox />
      {count > 99 ? "99+" : count}
    </Button>
  )
}
