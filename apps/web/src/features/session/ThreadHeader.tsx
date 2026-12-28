import type { Project, Session } from "@humanity/contracts"
import { cn } from "cn"
import type { ReactNode } from "react"
import { runsTitle } from "@/features/compare/runs"
import { useRunsOf } from "@/features/compare/useRuns"
import { AppHeader } from "@/features/layout/AppHeader"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { useIsActivePane } from "@/lib/activePane"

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
  return (
    <AppHeader actions={actions}>
      <div className="@container flex min-w-0 items-center gap-2 text-sm">
        <ProjectIcon project={project} className="size-4" />
        <span
          className="max-w-48 min-w-0 shrink-[4] truncate text-muted-foreground @max-sm:sr-only"
          title={project.name}
        >
          {project.name}
        </span>
        <span aria-hidden="true" className="shrink-0 text-muted-foreground/60 @max-sm:hidden">
          /
        </span>
        <h1
          className={cn("min-w-0 truncate font-semibold", !active && "text-muted-foreground")}
          title={title}
        >
          {title}
        </h1>
      </div>
    </AppHeader>
  )
}
