import type { MessageHit, Project, Session, SessionStatus } from "@humanity/contracts"
import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import {
  Archive,
  ArchiveRestore,
  GitBranch,
  GitFork,
  type LucideIcon,
  MessageCircleQuestionMark,
  Network,
  PencilLine,
  Terminal,
  Wrench,
} from "lucide-react"
import { runsTitle } from "@/features/compare/runs"
import { useRunsOf } from "@/features/compare/useRuns"
import { SearchSnippet } from "@/components/SearchSnippet"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { PROVIDERS, sessionProvider } from "@/features/providers/ProviderIcon"
import { useHasComposerDraft } from "@/features/session/drafts"
import { STATUS_TONE, TONE_TEXT } from "@/features/session/statusTone"
import { formatElapsed, useNow } from "@/lib/elapsed"
import { useUiPreferences } from "@/lib/uiPreferences"
import { THREAD_STATE, ThreadStatus } from "@/features/session/ThreadStatus"
import {
  approvalSession,
  usePendingApprovals,
  useThreadTelemetry,
} from "@/features/telemetry/atoms"
import { requestLine, type RequestKind } from "@/features/review/inboxTriage"
import { PullRequestIcon } from "@/features/telemetry/ThreadBadges"
import { useAtom } from "@effect/atom-react"
import { Checkbox } from "@/components/ui/checkbox"
import { isShelved } from "./ArchiveThreadButton.tsx"
import { selectedThreadsAtom, toggleSelected } from "./atoms.ts"

export function ThreadLink({
  session,
  project,
  activeId,
  onNavigate,
  attention,
  hit,
  inArchive = false,
}: {
  readonly session: Session
  readonly project: Project
  readonly activeId: string | undefined
  readonly onNavigate: () => void
  readonly attention?: SessionStatus | undefined
  readonly hit?: MessageHit | undefined
  readonly inArchive?: boolean
}) {
  const [{ threadRows }] = useUiPreferences()
  const minimal = threadRows === "minimal"
  const [selected, setSelected] = useAtom(selectedThreadsAtom)
  const selecting = selected.size > 0
  const runs = useRunsOf(session)
  const isSelected = runs.some((run) => selected.has(run.id))
  const open = runs.find((run) => run.id === activeId)
  const active = open !== undefined
  return (
    <Link
      to="/projects/$projectId/sessions/$sessionId"
      params={{ projectId: project.id, sessionId: (open ?? session).id }}
      search={hit === undefined ? {} : { message: hit.messageId }}
      onClick={(event) => {
        if (event.shiftKey || selecting) {
          event.preventDefault()
          setSelected(
            isSelected
              ? new Set([...selected].filter((id) => !runs.some((run) => run.id === id)))
              : toggleSelected(selected, session.id),
          )
          return
        }
        onNavigate()
      }}
      draggable={false}
      data-active={active}
      data-selected={isSelected}
      aria-current={active ? "page" : undefined}
      title={threadHint(session, runs, project)}
      className={cn(
        "flex w-full gap-2 rounded-md text-left ring-sidebar-ring outline-hidden transition-colors data-[selected=true]:bg-sidebar-primary/10 data-[selected=true]:ring-1 data-[selected=true]:ring-sidebar-primary/50 group-hover/menu-item:bg-sidebar-accent group-hover/menu-item:text-sidebar-accent-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 data-[active=true]:bg-sidebar-selected data-[active=true]:text-sidebar-accent-foreground",
        "px-2 py-1.5",
      )}
    >
      {selecting && (
        <Checkbox
          checked={isSelected}
          tabIndex={-1}
          aria-label={isSelected ? "Selected" : "Not selected"}
          className="mt-0.5 pointer-events-none"
        />
      )}
      {minimal ? (
        <MinimalRow
          session={session}
          runs={runs}
          attention={attention}
          hit={hit}
          archived={!inArchive && isShelved(session)}
        />
      ) : (
        <FullRow
          session={session}
          runs={runs}
          project={project}
          active={active}
          attention={attention}
          hit={hit}
          archived={!inArchive && isShelved(session)}
        />
      )}
    </Link>
  )
}

function TitleLine({
  session,
  runs,
  quiet = false,
  children,
}: {
  readonly session: Session
  readonly runs: ReadonlyArray<Session>
  readonly quiet?: boolean
  readonly children?: ReactNode
}) {
  return (
    <div className="flex items-center gap-2">
      {children}
      <span
        className={cn(
          "min-w-0 flex-1 truncate text-2sm font-medium",
          quiet && "text-muted-foreground group-hover/menu-item:text-sidebar-accent-foreground",
        )}
      >
        {runsTitle(runs)}
      </span>
      <DraftMark sessionId={session.id} />
      {runs.some((run) => run.unreadAt != null) && (
        <span className="size-1.5 shrink-0 rounded-full bg-foreground" title="Unread">
          <span className="sr-only">Unread</span>
        </span>
      )}
      <span className="grid min-w-6.5 shrink-0 justify-items-end">
        <ThreadTime session={session} />
        <span
          aria-hidden
          className="invisible col-start-1 row-start-1 hidden items-center gap-1 border border-transparent px-2 text-xs font-medium whitespace-nowrap group-focus-within/menu-item:inline-flex group-hover/menu-item:inline-flex pointer-coarse:inline-flex"
        >
          {isShelved(session) ? (
            <ArchiveRestore className="size-3" />
          ) : (
            <Archive className="size-3" />
          )}
          {isShelved(session) ? "Unarchive" : "Archive"}
        </span>
      </span>
    </div>
  )
}

function DraftMark({ sessionId }: { readonly sessionId: string }) {
  if (!useHasComposerDraft(sessionId)) return null
  return (
    <span className="shrink-0 text-muted-foreground" title="Unsent draft">
      <PencilLine className="size-3.5" aria-hidden />
      <span className="sr-only">Unsent draft</span>
    </span>
  )
}

function MinimalRow({
  session,
  runs,
  attention,
  hit,
  archived,
}: {
  readonly session: Session
  readonly runs: ReadonlyArray<Session>
  readonly attention: SessionStatus | undefined
  readonly hit: MessageHit | undefined
  readonly archived: boolean
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <TitleLine session={session} runs={runs}>
        <ThreadStatus status={session.status} archived={archived} iconOnly />
        {attention !== undefined && <ChildAttention status={attention} />}
      </TitleLine>
      {hit !== undefined && (
        <SearchSnippet
          snippet={hit.snippet}
          className="line-clamp-1 pl-5 text-xs text-muted-foreground"
        />
      )}
    </div>
  )
}

const ACTIVE: ReadonlySet<SessionStatus> = new Set(["waiting_for_human", "error", "running"])

const REQUEST_ICON: Readonly<Record<RequestKind, LucideIcon>> = {
  change: PencilLine,
  question: MessageCircleQuestionMark,
  command: Terminal,
  tool: Wrench,
}

function FullRow({
  session,
  runs,
  project,
  active,
  attention,
  hit,
  archived,
}: {
  readonly session: Session
  readonly runs: ReadonlyArray<Session>
  readonly project: Project
  readonly active: boolean
  readonly attention: SessionStatus | undefined
  readonly hit: MessageHit | undefined
  readonly archived: boolean
}) {
  const telemetry = useThreadTelemetry(session.id)
  const busy = ACTIVE.has(session.status)
  const quiet = !busy && !active && runs.every((run) => run.unreadAt == null)
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <TitleLine session={session} runs={runs} quiet={quiet}>
        {(archived || session.status === "interrupted") && (
          <ThreadStatus status={session.status} archived={archived} iconOnly />
        )}
        {attention !== undefined && <ChildAttention status={attention} />}
      </TitleLine>
      <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
        <ThreadBranch session={session} />
        {runs.length > 1 && <span className="shrink-0 text-xs">{runs.length} runs</span>}
        <PullRequestIcon telemetry={telemetry} />
        <span className="shrink-0">
          <ProjectIcon project={project} className="size-3.5" />
          <span className="sr-only">{project.name}</span>
        </span>
      </div>
      {hit !== undefined && (
        <SearchSnippet
          snippet={hit.snippet}
          className="line-clamp-2 text-xs text-muted-foreground"
        />
      )}
      {busy && <ThreadNow session={session} activity={telemetry?.activity ?? undefined} />}
    </div>
  )
}

function ThreadBranch({ session }: { readonly session: Session }) {
  const Icon = session.inWorktree ? GitFork : GitBranch
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1">
      <Icon className="size-3 shrink-0" aria-hidden />
      <span className="sr-only">{session.inWorktree ? "Worktree branch " : "Branch "}</span>
      <span className="min-w-0 truncate font-mono text-xs">{session.branch}</span>
    </span>
  )
}

/** What a thread is doing, or what it wants from you. */
function ThreadNow({
  session,
  activity,
}: {
  readonly session: Session
  readonly activity: string | undefined
}) {
  const requests = usePendingApprovals().filter(
    (approval) => approvalSession(approval) === session.id,
  )
  const [first] = requests
  const request =
    session.status === "waiting_for_human" && first !== undefined ? requestLine(first) : undefined
  const state = THREAD_STATE[session.status]
  const Icon = request === undefined ? state.icon : REQUEST_ICON[request.kind]
  const doing = session.status === "running" ? /^(\S+) (.+)$/.exec(activity ?? "") : null
  const word = request?.word ?? doing?.[1] ?? state.word
  const detail =
    request?.detail ??
    doing?.[2] ??
    (session.status === "error"
      ? "Stopped before it finished"
      : session.status === "waiting_for_human"
        ? "Waiting for you"
        : "")
  const tone = STATUS_TONE[session.status]
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      <span
        className={cn(
          "flex shrink-0 items-center gap-1",
          tone === undefined ? "text-foreground" : TONE_TEXT[tone],
        )}
      >
        <Icon className="size-3.5 shrink-0" aria-hidden />
        {word}
      </span>
      <span
        className={cn(
          "min-w-0 truncate",
          request !== undefined && request.kind !== "question" && "font-mono",
        )}
      >
        {detail}
      </span>
      {request !== undefined && requests.length > 1 && (
        <span className="shrink-0 tabular-nums" title={`${requests.length} requests`}>
          +{requests.length - 1}
        </span>
      )}
    </span>
  )
}

const threadHint = (session: Session, runs: ReadonlyArray<Session>, project: Project): string =>
  [
    runsTitle(runs),
    `${project.name} · ${session.branch}${session.inWorktree ? " (worktree)" : ""}`,
    PROVIDERS[sessionProvider(session)].name,
    ...(runs.length < 2 ? [] : [`${runs.length} runs to compare`]),
    ...(session.origin === "claude-code" ? ["Started in Claude Code"] : []),
  ].join("\n")

const CHILD_ATTENTION: Partial<Record<SessionStatus, string>> = {
  waiting_for_human: "A thread started from it needs input",
  error: "A thread started from it stopped with an error",
  running: "A thread started from it is working",
}

function ChildAttention({ status }: { readonly status: SessionStatus }) {
  const label = CHILD_ATTENTION[status] ?? THREAD_STATE[status].label
  const tone = STATUS_TONE[status]
  const Icon = THREAD_STATE[status].icon
  return (
    <span
      className={cn(
        "flex shrink-0 items-center gap-0.5 rounded-sm border px-1",
        tone !== undefined && TONE_TEXT[tone],
      )}
      title={label}
    >
      <Network className="size-3 shrink-0" aria-hidden />
      <Icon className="size-3 shrink-0" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  )
}

function ThreadTime({ session }: { readonly session: Session }) {
  const live = session.status === "running" || session.status === "waiting_for_human"
  const now = useNow(live ? 1000 : 30_000)
  const elapsed = formatElapsed(now - Date.parse(session.updatedAt))
  return (
    <time
      dateTime={session.updatedAt}
      className={cn(
        "col-start-1 row-start-1 text-xs text-muted-foreground tabular-nums",
        "transition-opacity group-focus-within/menu-item:opacity-0 group-hover/menu-item:opacity-0 pointer-coarse:opacity-0",
      )}
    >
      {elapsed}
    </time>
  )
}
