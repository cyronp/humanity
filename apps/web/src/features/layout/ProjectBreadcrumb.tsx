import type { Project } from "@humanity/contracts"
import { cn } from "cn"
import type { ReactNode } from "react"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { ProjectSwitcher } from "@/features/projects/ProjectSwitcher"

export function ProjectBreadcrumb({
  project,
  page,
  status,
}: {
  readonly project: Project | undefined
  readonly page?: string | undefined
  readonly status?: ReactNode
}) {
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="min-w-0 flex-nowrap">
        <BreadcrumbItem className="min-w-0">
          <ProjectSwitcher
            current={project}
            nameClassName={page === undefined ? undefined : "@max-3xl/header:sr-only"}
            className={cn(
              "-ml-1 max-w-56",
              page === undefined ? "text-foreground" : "font-normal text-muted-foreground",
            )}
          />
        </BreadcrumbItem>
        {page !== undefined && (
          <>
            <BreadcrumbSeparator className="shrink-0" />
            <BreadcrumbItem className="min-w-0 flex-1 gap-2">
              <BreadcrumbPage className="truncate font-semibold" title={page}>
                {page}
              </BreadcrumbPage>
              {status}
            </BreadcrumbItem>
          </>
        )}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
