import { useAtomValue } from "@effect/atom-react"
import { type Approval, approvalKey, plural, type Project } from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, Inbox, MessageCircleQuestionMark } from "lucide-react"
import { useMemo } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { projectsAtom } from "@/features/projects/atoms"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { ChangeCard } from "@/features/review/ChangeCard"
import { ConfirmationCard } from "@/features/review/ConfirmationCard"
import { allSessionsAtom } from "@/features/session/atoms"
import { ThreadStatus } from "@/features/session/ThreadStatus"
import { formatTimeAgo } from "@/lib/elapsed"
import {
  closeInbox,
  type InboxGroup,
  inboxGroups,
  isQuestion,
  useInboxOpen,
  usePendingApprovals,
} from "./inbox.ts"

export function InboxDialog() {
  const open = useInboxOpen()
  const approvals = usePendingApprovals()
  const sessions = useAtomValue(allSessionsAtom)
  const projects = useAtomValue(projectsAtom)
  const groups = useMemo(
    () => inboxGroups(approvals, AsyncResult.isSuccess(sessions) ? sessions.value : []),
    [approvals, sessions],
  )
  const projectOf = useMemo(() => {
    const all = AsyncResult.isSuccess(projects) ? projects.value : []
    return new Map(all.map((project) => [project.id as string, project]))
  }, [projects])
  const count = groups.reduce((total, group) => total + group.approvals.length, 0)

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeInbox()}>
      <DialogContent className="flex max-h-[90svh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Inbox className="size-4" />
            Inbox
          </DialogTitle>
          <DialogDescription>
            {count === 0
              ? "Nothing waits for you."
              : `${plural(count, "request")} in ${plural(groups.length, "thread")} wait for you, the oldest first.`}
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-6 flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pb-1">
          {groups.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              When a thread asks before a file change, a command or a tool, it shows here.
            </p>
          ) : (
            groups.map((group) => (
              <ThreadRequests
                key={group.session.id}
                group={group}
                project={projectOf.get(group.session.projectId)}
              />
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function ThreadRequests({
  group,
  project,
}: {
  readonly group: InboxGroup
  readonly project: Project | undefined
}) {
  const navigate = useNavigate()
  const { session } = group
  const openThread = () => {
    closeInbox()
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId: session.projectId, sessionId: session.id },
    })
  }
  return (
    <section className="flex flex-col gap-3" aria-label={session.title}>
      <header className="flex min-w-0 items-center gap-2">
        {project !== undefined && <ProjectIcon project={project} className="size-5 shrink-0" />}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium" title={session.title}>
            {session.title}
          </span>
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            {project?.name}
            <ThreadStatus status={session.status} />
            <span>since {formatTimeAgo(group.since)}</span>
          </span>
        </div>
        <Button variant="ghost" size="sm" onClick={openThread}>
          Open thread
          <ArrowUpRight />
        </Button>
      </header>
      <div className="flex flex-col gap-3">
        {group.approvals.map((approval) => (
          <Request key={approvalKey(approval)} approval={approval} onOpenThread={openThread} />
        ))}
      </div>
    </section>
  )
}

function Request({
  approval,
  onOpenThread,
}: {
  readonly approval: Approval
  readonly onOpenThread: () => void
}) {
  if (isQuestion(approval)) {
    return (
      <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm">
        <MessageCircleQuestionMark className="size-4 shrink-0 text-warning" />
        <span className="flex-1">The agent asks you a question.</span>
        <Button variant="outline" size="sm" onClick={onOpenThread}>
          Answer it
        </Button>
      </div>
    )
  }
  return approval._tag === "change" ? (
    <ChangeCard change={approval.change} shortcuts={false} />
  ) : (
    <ConfirmationCard confirmation={approval.confirmation} />
  )
}
