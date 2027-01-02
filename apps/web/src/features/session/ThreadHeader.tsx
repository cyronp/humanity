import { isNoProject, type Project, type Session } from "@humanity/contracts"
import { cn } from "cn"
import { GitBranch, GitFork } from "lucide-react"
import type { ReactNode } from "react"
import { Hint } from "@/components/Hint"
import { runsTitle } from "@/features/compare/runs"
import { useRunsOf } from "@/features/compare/useRuns"
import { AppHeader } from "@/features/layout/AppHeader"
import { usePaneOwner } from "@/features/layout/pane"
import { PresetIcon } from "@/features/presets/PresetIcon"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { useThreadTelemetry } from "@/features/telemetry/atoms"
import { PullRequestIcon, pullRequestLabel } from "@/features/telemetry/ThreadBadges"
import { useIsActivePane } from "@/lib/activePane"
import { requestGitView } from "./panel/gitViewRequest.ts"

export function ThreadHeader({
  project,
  session,
  actions,
}: {
  readonly project: Project
  readonly session: Session
  readonly actions?: ReactNode
}) {
  const active = useIsActivePane()
  const title = runsTitle(useRunsOf(session))
  const owner = usePaneOwner()
  const telemetry = useThreadTelemetry(session.id)
  const isRepo = !isNoProject(project.id)
  const diff = telemetry?.diff
  const pullRequest = telemetry?.pullRequest
  const BranchIcon = session.inWorktree ? GitFork : GitBranch
  return (
    <AppHeader actions={actions}>
      <div className="@container flex min-w-0 flex-1 items-center gap-2 text-sm">
        <ProjectIcon project={project} className="size-4 shrink-0" />
        <span
          className="max-w-44 min-w-0 shrink-[4] truncate text-muted-foreground @max-sm:sr-only"
          title={project.name}
        >
          {project.name}
        </span>
        <span aria-hidden="true" className="shrink-0 text-muted-foreground/50 @max-sm:hidden">
          /
        </span>
        <h1
          className={cn("min-w-0 truncate font-semibold", !active && "text-muted-foreground")}
          title={title}
        >
          {title}
        </h1>
        {session.preset != null && (
          <Hint label="Preset">
            <span className="flex max-w-40 shrink-0 items-center gap-1 text-xs text-muted-foreground @max-md:hidden">
              <PresetIcon name={session.preset.icon} className="size-3 shrink-0" />
              <span className="truncate">{session.preset.name}</span>
            </span>
          </Hint>
        )}
        {isRepo && (
          <div className="ml-auto flex shrink-0 items-center gap-1.5 @max-md:hidden">
            <Hint label={session.inWorktree ? "Worktree branch" : "Branch"}>
              <button
                type="button"
                onClick={() => requestGitView(owner, "changes")}
                className="flex max-w-48 items-center gap-1 rounded-md border border-border/70 bg-card/80 px-2 py-0.5 font-mono text-2xs text-muted-foreground transition-colors hover:border-border hover:text-foreground"
              >
                <BranchIcon className="size-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{session.branch}</span>
              </button>
            </Hint>
            {diff != null && (diff.additions > 0 || diff.deletions > 0 || diff.files > 0) && (
              <Hint label="Open changes">
                <button
                  type="button"
                  onClick={() => requestGitView(owner, "changes")}
                  className="flex items-center gap-1 rounded-md border border-border/70 bg-card/80 px-2 py-0.5 font-mono text-2xs tabular-nums transition-colors hover:border-border"
                >
                  <span className="text-git-added">+{diff.additions}</span>
                  <span className="text-git-deleted">−{diff.deletions}</span>
                </button>
              </Hint>
            )}
            {pullRequest != null && (
              <Hint label={pullRequestLabel(pullRequest)}>
                <button
                  type="button"
                  onClick={() => requestGitView(owner, "pull-request")}
                  className="flex items-center gap-1 rounded-md border border-border/70 bg-card/80 px-2 py-0.5 text-2xs font-medium text-muted-foreground transition-colors hover:border-border hover:text-foreground"
                >
                  <PullRequestIcon telemetry={telemetry} />
                  <span className="tabular-nums">#{pullRequest.number}</span>
                </button>
              </Hint>
            )}
          </div>
        )}
      </div>
    </AppHeader>
  )
}
