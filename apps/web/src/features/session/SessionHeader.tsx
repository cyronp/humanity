import type { Project, Session } from "@humanity/contracts"
import { Columns3 } from "lucide-react"
import { openCompare } from "@/features/compare/compare"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { NextThreadChip } from "@/features/attention/NextThreadChip"
import { AppHeader } from "@/features/layout/AppHeader"
import { ProjectBreadcrumb } from "@/features/layout/ProjectBreadcrumb"
import { ThreadStatus } from "@/features/session/ThreadStatus"
import { OverlapBadge } from "@/features/telemetry/OverlapBadge"
import { TimeSpentTooltip } from "./TimeSpentTooltip.tsx"

export function SessionHeader({
  project,
  session,
  actions,
}: {
  readonly project: Project
  readonly session: Session
  readonly actions?: ReactNode
}) {
  return (
    <AppHeader
      actions={
        <>
          <NextThreadChip />
          {session.groupId != null && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="muted"
                  size="icon"
                  aria-label="Compare runs"
                  onClick={() => openCompare(session.groupId ?? "")}
                >
                  <Columns3 />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Compare runs</TooltipContent>
            </Tooltip>
          )}
          {actions}
        </>
      }
    >
      <ProjectBreadcrumb
        project={project}
        page={session.title}
        status={
          <span className="flex shrink-0 items-center gap-2">
            <TimeSpentTooltip sessionId={session.id}>
              <span className="text-xs text-muted-foreground">
                <span className="max-sm:hidden">
                  <ThreadStatus status={session.status} />
                </span>
                <span className="sm:hidden">
                  <ThreadStatus status={session.status} iconOnly />
                </span>
              </span>
            </TimeSpentTooltip>
            <OverlapBadge session={session} compact />
          </span>
        }
      />
    </AppHeader>
  )
}
