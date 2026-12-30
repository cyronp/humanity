import {
  attentionLevel,
  checksFailed,
  type MessageHit,
  type Project,
  type Session,
  type SessionStatus,
  isNoProject,
  NO_PROJECT,
} from "@humanity/contracts"
import { type ComponentType, memo, type ReactNode, type SVGProps } from "react"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import {
  Archive,
  ArchiveRestore,
  CircleAlert,
  CircleX,
  FileDiff,
  GitBranch,
  GitFork,
  GitMerge,
  MessageCircleQuestionMark,
  Network,
  PencilLine,
  Terminal,
  Wrench,
} from "lucide-react"
import { runsTitle } from "@/features/compare/runs"
import { useRunsOf } from "@/features/compare/useRuns"
import { SearchSnippet } from "@/components/SearchSnippet"
import { NoProjectIcon, ProjectIcon } from "@/features/projects/ProjectIcon"
import { PROVIDERS, sessionProvider } from "@/features/providers/ProviderIcon"
import { useHasComposerDraft } from "@/features/session/drafts"
import { PixelLoader } from "@/components/brand/PixelLoader"
import { STATUS_TONE, type StatusTone, TONE_TEXT } from "@/features/session/statusTone"
import { formatElapsed, useNow } from "@/lib/elapsed"
import { useUiPreferences } from "@/lib/uiPreferences"
import { THREAD_STATE, ThreadStatus } from "@/features/session/ThreadStatus"
import {
  approvalSession,
  usePendingApprovals,
  useThreadTelemetry,
} from "@/features/telemetry/atoms"
import { PullRequestIcon } from "@/features/telemetry/ThreadBadges"
import { useAtom } from "@effect/atom-react"
import { Checkbox } from "@/components/ui/checkbox"
import { isShelved } from "./ArchiveThreadButton.tsx"
import { selectedThreadsAtom, toggleSelected } from "./atoms.ts"
import { PLAN_ICON } from "@/features/policy/AutonomyPicker"
import { useOpenBeside } from "@/features/panes/openBeside"
import { useShownThreads } from "@/features/panes/shownThreads"
import { type NowKind, threadNow, type ThreadNow } from "./threadNow.ts"

export const ThreadLink = memo(function ThreadLink({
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
  const shownThreads = useShownThreads()
  const focused = runs.find((run) => run.id === activeId)
  const active = focused !== undefined
  const open = focused ?? runs.find((run) => shownThreads.includes(run.id))
  const openBeside = useOpenBeside()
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
        if (event.altKey) {
          event.preventDefault()
          openBeside(open ?? session, hit?.messageId)
        }
        onNavigate()
      }}
      draggable={false}
      data-thread-link={(open ?? session).id}
      data-active={active}
      data-beside={open !== undefined && !active}
      data-selected={isSelected}
      aria-current={active ? "page" : undefined}
      title={threadHint(session, runs, project, shownThreads.length > 0 && open === undefined)}
      className={cn(
        "flex w-full scroll-my-6 gap-2 rounded-md text-left ring-sidebar-ring outline-hidden transition-colors data-[selected=true]:bg-sidebar-primary/10 group-hover/menu-item:bg-sidebar-accent group-hover/menu-item:text-sidebar-accent-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 data-[beside=true]:bg-sidebar-selected/60 data-[active=true]:bg-sidebar-selected data-[active=true]:text-sidebar-accent-foreground",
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
          open={open !== undefined}
          attention={attention}
          hit={hit}
          archived={!inArchive && isShelved(session)}
        />
      )}
    </Link>
  )
})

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
  const telemetry = useThreadTelemetry(session.id)
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <TitleLine session={session} runs={runs}>
        {checksFailed(session, telemetry) ? (
          <span className="shrink-0 text-destructive" title="Checks failed">
            <CircleX className="size-3.5" aria-hidden />
            <span className="sr-only">Checks failed</span>
          </span>
        ) : (
          <ThreadStatus
            status={attentionLevel(session, telemetry) === "working" ? "running" : session.status}
            archived={archived}
            iconOnly
          />
        )}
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

const NOW: Readonly<
  Record<
    NowKind,
    { readonly icon: ComponentType<SVGProps<SVGSVGElement>>; readonly tone: StatusTone }
  >
> = {
  change: { icon: PencilLine, tone: "warning" },
  question: { icon: MessageCircleQuestionMark, tone: "warning" },
  plan: { icon: PLAN_ICON, tone: "warning" },
  command: { icon: Terminal, tone: "warning" },
  tool: { icon: Wrench, tone: "warning" },
  input: { icon: MessageCircleQuestionMark, tone: "warning" },
  working: { icon: PixelLoader, tone: "active" },
  error: { icon: CircleAlert, tone: "destructive" },
  checks: { icon: CircleX, tone: "destructive" },
  review: { icon: FileDiff, tone: "success" },
  merging: { icon: GitMerge, tone: "active" },
}

const MONO: ReadonlySet<NowKind> = new Set(["change", "command", "tool"])

function FullRow({
  session,
  runs,
  project,
  open,
  attention,
  hit,
  archived,
}: {
  readonly session: Session
  readonly runs: ReadonlyArray<Session>
  readonly project: Project
  readonly open: boolean
  readonly attention: SessionStatus | undefined
  readonly hit: MessageHit | undefined
  readonly archived: boolean
}) {
  const telemetry = useThreadTelemetry(session.id)
  const requests = usePendingApprovals().filter(
    (approval) => approvalSession(approval) === session.id,
  )
  const line = threadNow(session, telemetry, requests)
  const quiet = line === undefined && !open && runs.every((run) => run.unreadAt == null)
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
        {!isNoProject(project.id) && (
          <span className="shrink-0">
            <ProjectIcon project={project} className="size-3.5" />
            <span className="sr-only">{project.name}</span>
          </span>
        )}
      </div>
      {hit !== undefined && (
        <SearchSnippet
          snippet={hit.snippet}
          className="line-clamp-2 text-xs text-muted-foreground"
        />
      )}
      {line !== undefined && <NowLine line={line} />}
    </div>
  )
}

function ThreadBranch({ session }: { readonly session: Session }) {
  if (isNoProject(session.projectId)) {
    return (
      <span className="flex min-w-0 flex-1 items-center gap-1 text-xs">
        <NoProjectIcon className="size-3 shrink-0" aria-hidden />
        {NO_PROJECT.name}
      </span>
    )
  }
  const Icon = session.inWorktree ? GitFork : GitBranch
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1">
      <Icon className="size-3 shrink-0" aria-hidden />
      <span className="sr-only">{session.inWorktree ? "Worktree branch " : "Branch "}</span>
      <span className="min-w-0 truncate font-mono text-xs">{session.branch}</span>
    </span>
  )
}

function NowLine({ line }: { readonly line: ThreadNow }) {
  const { icon: Icon, tone } = NOW[line.kind]
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      <span className={cn("flex shrink-0 items-center gap-1", TONE_TEXT[tone])}>
        <Icon className="size-3.5 shrink-0" aria-hidden />
        {line.kind === "review" && <span className="sr-only">To review: </span>}
        {line.word}
      </span>
      <span className={cn("min-w-0 truncate tabular-nums", MONO.has(line.kind) && "font-mono")}>
        {line.detail}
      </span>
      {line.more > 0 && (
        <span className="shrink-0 tabular-nums" title={`${line.more + 1} requests`}>
          +{line.more}
        </span>
      )}
    </span>
  )
}

const threadHint = (
  session: Session,
  runs: ReadonlyArray<Session>,
  project: Project,
  opensBeside: boolean,
): string =>
  [
    runsTitle(runs),
    isNoProject(project.id)
      ? project.name
      : `${project.name} · ${session.branch}${session.inWorktree ? " (worktree)" : ""}`,
    PROVIDERS[sessionProvider(session)].name,
    ...(runs.length < 2 ? [] : [`${runs.length} runs to compare`]),
    ...(session.origin === "claude-code" ? ["Started in Claude Code"] : []),
    ...(opensBeside ? ["Alt+click to open beside"] : []),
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
