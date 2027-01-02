import { isNoProject, type Project, type Session, type SessionStatus } from "@humanity/contracts"
import { cn } from "cn"
import { Archive, GitBranch, GitFork, Network, PencilLine } from "lucide-react"
import type { ReactNode } from "react"
import { runsTitle } from "@/features/compare/runs"
import { AUTONOMY_OPTIONS } from "@/features/policy/AutonomyPicker"
import { NoProjectIcon, ProjectIcon } from "@/features/projects/ProjectIcon"
import { effortLabel } from "@/features/providers/effort"
import { modelDisplayName } from "@/features/providers/models"
import { ProviderIcon, sessionProvider } from "@/features/providers/ProviderIcon"
import { useProviderModels } from "@/features/providers/useProviderModels"
import { useHasComposerDraft } from "@/features/session/drafts"
import { STATUS_TONE, TONE_TEXT } from "@/features/session/statusTone"
import { THREAD_STATE } from "@/features/session/ThreadStatus"
import { PullRequestIcon, pullRequestLabel } from "@/features/telemetry/ThreadBadges"
import { formatElapsed, useNow } from "@/lib/elapsed"
import { isShelved } from "./ArchiveThreadButton.tsx"
import { childAttentionLabel } from "./childAttention.ts"
import { NowIcon } from "./NowIcon.tsx"
import { MONO, NOW } from "./nowLook.ts"
import { type CardChanges, type CardList, type CardRequest, cardFacts } from "./cardFacts.ts"
import { shownKind, type ThreadNow } from "./threadNow.ts"
import { useThreadNow } from "./useThreadNow.ts"

export function ThreadCard({
  session,
  runs,
  project,
  attention,
  placed,
}: {
  readonly session: Session
  readonly runs: ReadonlyArray<Session>
  readonly project: Project
  readonly attention: SessionStatus | undefined
  readonly placed: boolean
}) {
  const { telemetry, requests, line } = useThreadNow(session)
  const hasDraft = useHasComposerDraft(session.id)
  const facts = cardFacts(session, telemetry, requests, line)
  const pullRequest = telemetry?.pullRequest
  return (
    <>
      <p className="text-2sm font-medium wrap-anywhere">{runsTitle(runs)}</p>
      <StateLine session={session} line={line} label={facts.label} />
      {facts.details.map((detail) => (
        <p key={detail} className="text-muted-foreground wrap-anywhere">
          {detail}
        </p>
      ))}
      <Requests requests={facts.requests} mixed={facts.mixed} />
      {facts.changes !== undefined && <Changes changes={facts.changes} />}
      {(placed || line === undefined) && <Place session={session} project={project} />}
      {pullRequest != null && (
        <Fact icon={<PullRequestIcon telemetry={telemetry} />}>
          <span aria-hidden>{pullRequestLabel(pullRequest)}</span>
        </Fact>
      )}
      {attention !== undefined && (
        <Fact icon={<Network className="size-3.5" aria-hidden />}>
          {childAttentionLabel(attention)}
        </Fact>
      )}
      {hasDraft && <Fact icon={<PencilLine className="size-3.5" aria-hidden />}>Unsent draft</Fact>}
      <RunsOn session={session} runs={runs} />
    </>
  )
}

function StateLine({
  session,
  line,
  label,
}: {
  readonly session: Session
  readonly line: ThreadNow | undefined
  readonly label: string | undefined
}) {
  const live = session.status === "running" || session.status === "waiting_for_human"
  const now = useNow(live ? 1000 : 30_000)
  const settled =
    isShelved(session) && session.status !== "ended"
      ? { label: "Archived", icon: Archive, tone: undefined }
      : { ...THREAD_STATE[session.status], tone: STATUS_TONE[session.status] }
  const tone = line === undefined ? settled.tone : NOW[line.kind].tone
  return (
    <div className="flex items-center justify-between gap-3">
      <span
        className={cn(
          "flex min-w-0 items-center gap-1.5 font-medium",
          tone === undefined ? "text-muted-foreground" : TONE_TEXT[tone],
        )}
      >
        {line === undefined ? (
          <settled.icon className="size-3.5 shrink-0" aria-hidden />
        ) : (
          <NowIcon line={line} />
        )}
        {line === undefined ? settled.label : label}
      </span>
      <time dateTime={session.updatedAt} className="shrink-0 text-muted-foreground tabular-nums">
        {formatElapsed(now - Date.parse(session.updatedAt))}
      </time>
    </div>
  )
}

function Requests({
  requests: { shown, more },
  mixed,
}: {
  readonly requests: CardList<CardRequest>
  readonly mixed: boolean
}) {
  if (shown.length === 0) return null
  return (
    <ul className="flex flex-col gap-1">
      {shown.map(({ kind, text }) => {
        const shownAs = shownKind(kind)
        const { icon: Icon } = NOW[shownAs]
        return (
          <li key={`${kind}:${text}`} className="flex gap-1.5">
            {mixed && (
              <Icon className="mt-px size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            )}
            <span
              className={cn(
                "min-w-0 wrap-anywhere",
                MONO.has(shownAs) && "font-mono",
                kind === "command" && "line-clamp-3",
              )}
            >
              {text}
            </span>
          </li>
        )
      })}
      <More count={more} />
    </ul>
  )
}

function Changes({ changes }: { readonly changes: CardChanges }) {
  const { files, additions, deletions, paths } = changes
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between gap-3 text-muted-foreground tabular-nums">
        <span>{files === 1 ? "1 file" : `${files} files`}</span>
        <span>
          <span className="text-success">+{additions}</span>{" "}
          <span className="text-destructive">−{deletions}</span>
        </span>
      </div>
      {paths.shown.length > 0 && (
        <ul className="flex flex-col gap-1">
          {paths.shown.map((path) => (
            <li key={path} className="font-mono wrap-anywhere">
              {path}
            </li>
          ))}
          <More count={paths.more} />
        </ul>
      )}
    </div>
  )
}

function More({ count }: { readonly count: number }) {
  if (count <= 0) return null
  return <li className="text-muted-foreground tabular-nums">+{count} more</li>
}

function Fact({ icon, children }: { readonly icon: ReactNode; readonly children: ReactNode }) {
  return (
    <div className="flex items-start gap-1.5 text-muted-foreground">
      <span className="mt-px shrink-0">{icon}</span>
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </div>
  )
}

function Place({ session, project }: { readonly session: Session; readonly project: Project }) {
  if (isNoProject(project.id)) {
    return <Fact icon={<NoProjectIcon className="size-3.5" aria-hidden />}>{project.name}</Fact>
  }
  const Branch = session.inWorktree ? GitFork : GitBranch
  return (
    <>
      <Fact icon={<ProjectIcon project={project} className="size-3.5" />}>{project.name}</Fact>
      <Fact icon={<Branch className="size-3.5" aria-hidden />}>
        <span className="font-mono">{session.branch}</span>
      </Fact>
    </>
  )
}

function RunsOn({
  session,
  runs,
}: {
  readonly session: Session
  readonly runs: ReadonlyArray<Session>
}) {
  const { models } = useProviderModels()
  const provider = sessionProvider(session)
  const mode = AUTONOMY_OPTIONS.find((option) => option.value === session.autonomy)
  return (
    <div className="flex items-center justify-between gap-3 border-t pt-2 text-muted-foreground">
      {runs.length > 1 ? (
        <span>{runs.length} runs to compare</span>
      ) : (
        <span className="flex min-w-0 items-center gap-1.5">
          <ProviderIcon provider={provider} model={session.model} className="size-3.5" />
          <span className="truncate">
            {modelDisplayName(models[provider], session.model)}
            {session.effort !== null && ` · ${effortLabel(session.effort)}`}
          </span>
        </span>
      )}
      <span className="shrink-0">{mode?.label}</span>
    </div>
  )
}
