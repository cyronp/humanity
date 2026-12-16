import type { MessageHit, Project, Session, SessionStatus } from "@humanity/contracts"
import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import {
  Archive,
  ArchiveRestore,
  Columns3,
  GitBranch,
  GitFork,
  Network,
  PencilLine,
  SquareTerminal,
} from "lucide-react"
import { SearchSnippet } from "@/components/SearchSnippet"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { ProviderIcon, sessionProvider } from "@/features/providers/ProviderIcon"
import { useHasComposerDraft } from "@/features/session/drafts"
import { STATUS_TONE, TONE_TEXT } from "@/features/session/statusTone"
import { formatElapsed, useNow } from "@/lib/elapsed"
import { useUiPreferences } from "@/lib/uiPreferences"
import { THREAD_STATE, ThreadStatus } from "@/features/session/ThreadStatus"
import { useThreadTelemetry } from "@/features/telemetry/atoms"
import {
  ActivityLine,
  DiffStat,
  PendingPill,
  PullRequestDot,
} from "@/features/telemetry/ThreadBadges"
import { useAtom } from "@effect/atom-react"
import { Checkbox } from "@/components/ui/checkbox"
import { isShelved } from "./ArchiveThreadButton.tsx"
import { selectedThreadsAtom, toggleSelected } from "./atoms.ts"

export function ThreadLink({
  session,
  project,
  active,
  onNavigate,
  attention,
  hit,
  inArchive = false,
}: {
  readonly session: Session
  readonly project: Project
  readonly active: boolean
  readonly onNavigate: () => void
  readonly attention?: SessionStatus | undefined
  readonly hit?: MessageHit | undefined
  readonly inArchive?: boolean
}) {
  const [{ threadRows }] = useUiPreferences()
  const minimal = threadRows === "minimal"
  const [selected, setSelected] = useAtom(selectedThreadsAtom)
  const selecting = selected.size > 0
  const isSelected = selected.has(session.id)
  return (
    <Link
      to="/projects/$projectId/sessions/$sessionId"
      params={{ projectId: project.id, sessionId: session.id }}
      search={hit === undefined ? {} : { message: hit.messageId }}
      onClick={(event) => {
        if (event.shiftKey || selecting) {
          event.preventDefault()
          setSelected(toggleSelected(selected, session.id))
          return
        }
        onNavigate()
      }}
      draggable={false}
      data-active={active}
      data-selected={isSelected}
      aria-current={active ? "page" : undefined}
      title={minimal ? `${project.name} · ${session.branch}` : undefined}
      className={cn(
        "flex w-full gap-2 rounded-md text-left ring-sidebar-ring outline-hidden transition-colors data-[selected=true]:bg-sidebar-primary/10 data-[selected=true]:ring-1 data-[selected=true]:ring-sidebar-primary/50 group-hover/menu-item:bg-sidebar-accent group-hover/menu-item:text-sidebar-accent-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground",
        minimal ? "px-2 py-1.5" : "p-2",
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
          attention={attention}
          hit={hit}
          archived={!inArchive && isShelved(session)}
        />
      ) : (
        <FullRow
          session={session}
          project={project}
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
  children,
}: {
  readonly session: Session
  readonly children?: ReactNode
}) {
  return (
    <div className="flex items-center gap-2">
      {children}
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{session.title}</span>
      <DraftMark sessionId={session.id} />
      {session.unreadAt != null && (
        <span className="size-2 shrink-0 rounded-full bg-brand-mark" title="Unread">
          <span className="sr-only">Unread</span>
        </span>
      )}
      <span className="grid shrink-0 justify-items-end">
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
      <PencilLine className="size-3" aria-hidden />
      <span className="sr-only">Unsent draft</span>
    </span>
  )
}

function MinimalRow({
  session,
  attention,
  hit,
  archived,
}: {
  readonly session: Session
  readonly attention: SessionStatus | undefined
  readonly hit: MessageHit | undefined
  readonly archived: boolean
}) {
  const telemetry = useThreadTelemetry(session.id)
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <TitleLine session={session}>
        <ThreadStatus status={session.status} archived={archived} iconOnly />
        {attention !== undefined && <ChildAttention status={attention} />}
        <PendingPill telemetry={telemetry} />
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

function FullRow({
  session,
  project,
  attention,
  hit,
  archived,
}: {
  readonly session: Session
  readonly project: Project
  readonly attention: SessionStatus | undefined
  readonly hit: MessageHit | undefined
  readonly archived: boolean
}) {
  const telemetry = useThreadTelemetry(session.id)
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <TitleLine session={session} />
      <div className="flex min-w-0 items-start gap-2">
        <span className="min-w-0 flex-1">
          <ThreadBranch session={session} />
        </span>
        <DiffStat telemetry={telemetry} className="mt-0.5" />
      </div>
      <ActivityLine telemetry={telemetry} />
      {hit !== undefined && (
        <SearchSnippet
          snippet={hit.snippet}
          className="line-clamp-2 text-xs text-muted-foreground"
        />
      )}
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="flex min-w-0 items-center gap-1.5">
          <ThreadStatus status={session.status} archived={archived} />
          {attention !== undefined && <ChildAttention status={attention} />}
          <PendingPill telemetry={telemetry} />
          <span aria-hidden className="text-muted-foreground/60">
            ·
          </span>
          <span className="truncate">{project.name}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <PullRequestDot telemetry={telemetry} />
          {session.groupId != null && (
            <span title="One of several runs compared">
              <Columns3 className="size-3.5" aria-hidden />
              <span className="sr-only">One of several runs compared</span>
            </span>
          )}
          {session.origin === "claude-code" && (
            <span title="Started in Claude Code">
              <SquareTerminal className="size-3.5" aria-hidden />
              <span className="sr-only">Started in Claude Code</span>
            </span>
          )}
          <ProjectIcon project={project} className="size-3.5" />
          <ProviderIcon provider={sessionProvider(session)} className="size-3.5" />
        </span>
      </div>
    </div>
  )
}

function ThreadBranch({ session }: { readonly session: Session }) {
  const cut = session.branch.lastIndexOf("/") + 1
  const Icon = session.inWorktree ? GitFork : GitBranch
  return (
    <span className="flex min-w-0 items-start gap-1 text-muted-foreground">
      <Icon className="mt-0.5 size-3 shrink-0" aria-hidden />
      <span className="sr-only">{session.inWorktree ? "Worktree branch " : "Branch "}</span>
      <span className="min-w-0 font-mono text-xs leading-snug wrap-anywhere">
        <span className="text-muted-foreground/70">{session.branch.slice(0, cut)}</span>
        <span className={cn(session.status !== "ended" && "text-sidebar-foreground")}>
          {session.branch.slice(cut)}
        </span>
      </span>
    </span>
  )
}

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
      <Icon
        className={cn("size-3 shrink-0", THREAD_STATE[status].spin && "animate-spin")}
        aria-hidden
      />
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
