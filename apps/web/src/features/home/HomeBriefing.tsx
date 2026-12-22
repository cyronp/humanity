import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { type Approval, plural, type Project, type Session } from "@humanity/contracts"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { projectsAtom } from "@/features/projects/atoms"
import { inboxOpenAtom } from "@/features/review/ApprovalInbox"
import { approvalSummary } from "@/features/review/inboxTriage"
import { allSessionsAtom } from "@/features/session/atoms"
import { ThreadStatus } from "@/features/session/ThreadStatus"
import {
  approvalSession,
  useAllTelemetry,
  usePendingApprovals,
  useThreadTelemetry,
} from "@/features/telemetry/atoms"
import { PullRequestDot } from "@/features/telemetry/ThreadBadges"
import { formatElapsed, useNow } from "@/lib/elapsed"
import { briefingOf, isQuiet } from "./briefing.ts"

const FIRST_ROWS = 4

export function HomeBriefing() {
  const sessionsResult = useAtomValue(allSessionsAtom)
  const projectsResult = useAtomValue(projectsAtom)
  const telemetry = useAllTelemetry()
  const approvals = usePendingApprovals()
  const openInbox = useAtomSet(inboxOpenAtom)
  const sessions = AsyncResult.isSuccess(sessionsResult) ? sessionsResult.value : undefined
  const briefing = useMemo(
    () => (sessions === undefined ? undefined : briefingOf(sessions, telemetry)),
    [sessions, telemetry],
  )
  const projects = useMemo(
    () =>
      new Map(
        (AsyncResult.isSuccess(projectsResult) ? projectsResult.value : []).map((project) => [
          project.id as string,
          project,
        ]),
      ),
    [projectsResult],
  )

  if (briefing === undefined || sessions === undefined || sessions.length === 0) return null
  if (isQuiet(briefing)) {
    return (
      <p className="mt-6 text-sm text-muted-foreground">All quiet. Nothing is waiting for you.</p>
    )
  }

  const row = (session: Session, note: ReactNode) => (
    <BriefingRow
      key={session.id}
      session={session}
      project={projects.get(session.projectId)}
      note={note}
    />
  )

  return (
    <div className="mt-6 flex w-full max-w-2xl flex-col gap-5">
      <BriefingSection
        title="Needs you"
        sessions={briefing.needsYou}
        urgent
        action={
          approvals.length > 0 && (
            <Button
              variant="brand-link"
              size="xs"
              className="h-auto"
              onClick={() => openInbox(true)}
            >
              Review {approvals.length === 1 ? "1 request" : `all ${approvals.length} requests`}
            </Button>
          )
        }
        renderRow={(session) =>
          row(
            session,
            <RequestNote
              session={session}
              approvals={approvals.filter((approval) => approvalSession(approval) === session.id)}
            />,
          )
        }
      />
      <BriefingSection
        title="Working"
        sessions={briefing.working}
        renderRow={(session) => row(session, <ActivityNote session={session} />)}
      />
      <BriefingSection
        title="Ready to review"
        sessions={briefing.ready}
        renderRow={(session) => row(session, <ReviewNote session={session} />)}
      />
    </div>
  )
}

function BriefingSection({
  title,
  sessions,
  urgent = false,
  action,
  renderRow,
}: {
  readonly title: string
  readonly sessions: ReadonlyArray<Session>
  readonly urgent?: boolean
  readonly action?: ReactNode
  readonly renderRow: (session: Session) => ReactNode
}) {
  const [all, setAll] = useState(false)
  if (sessions.length === 0) return null
  const shown = all ? sessions : sessions.slice(0, FIRST_ROWS)
  const hidden = sessions.length - shown.length
  return (
    <section aria-label={title} className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5 px-3 text-xs font-medium text-muted-foreground">
        <h2 className={cn(urgent && "text-warning")}>{title}</h2>
        <span className={cn("tabular-nums opacity-80", urgent && "text-warning")}>
          {sessions.length}
        </span>
        <span className="ml-auto">{action}</span>
      </div>
      <ul
        className={cn(
          "flex flex-col",
          urgent && "divide-y overflow-hidden rounded-xl border bg-card shadow-xs",
        )}
      >
        {shown.map((session) => (
          <li key={session.id}>{renderRow(session)}</li>
        ))}
      </ul>
      {hidden > 0 && (
        <Button variant="muted" size="xs" className="self-start px-3" onClick={() => setAll(true)}>
          Show {hidden} more
        </Button>
      )}
    </section>
  )
}

function BriefingRow({
  session,
  project,
  note,
}: {
  readonly session: Session
  readonly project: Project | undefined
  readonly note: ReactNode
}) {
  const now = useNow(30_000)
  return (
    <Link
      to="/projects/$projectId/sessions/$sessionId"
      params={{ projectId: session.projectId, sessionId: session.id }}
      className="flex h-10 items-center gap-3 rounded-lg px-3 text-sm outline-hidden transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <ThreadStatus status={session.status} quiet={session.unreadAt == null} iconOnly />
      <span className="max-w-[45%] shrink-0 truncate font-medium">{session.title}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground">
        {note}
      </span>
      <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
        {project !== undefined && (
          <span title={project.name}>
            <ProjectIcon project={project} className="size-4" />
            <span className="sr-only">{project.name}</span>
          </span>
        )}
        <time dateTime={session.updatedAt} className="min-w-7 text-right tabular-nums">
          {formatElapsed(now - Date.parse(session.updatedAt))}
        </time>
      </span>
    </Link>
  )
}

function RequestNote({
  session,
  approvals,
}: {
  readonly session: Session
  readonly approvals: ReadonlyArray<Approval>
}) {
  const [first] = approvals
  if (first === undefined) {
    return (
      <span className="truncate">
        {session.status === "error" ? "Stopped with an error" : "Waiting for your answer"}
      </span>
    )
  }
  return (
    <>
      <span className="truncate">{approvalSummary(first).headline}</span>
      {approvals.length > 1 && (
        <span className="shrink-0 tabular-nums">+{approvals.length - 1} more</span>
      )}
    </>
  )
}

function ActivityNote({ session }: { readonly session: Session }) {
  const activity = useThreadTelemetry(session.id)?.activity
  return <span className="truncate">{activity ?? "Working"}…</span>
}

function ReviewNote({ session }: { readonly session: Session }) {
  const telemetry = useThreadTelemetry(session.id)
  const diff = telemetry?.diff
  return (
    <>
      {diff != null && diff.files > 0 && (
        <span className="flex shrink-0 items-center gap-1.5">
          {plural(diff.files, "file")}
          <span className="font-mono">
            <span className="text-git-added">+{diff.additions}</span>{" "}
            <span className="text-git-deleted">−{diff.deletions}</span>
          </span>
        </span>
      )}
      <PullRequestDot telemetry={telemetry} />
    </>
  )
}
