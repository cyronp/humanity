import { useAtomValue } from "@effect/atom-react"
import { isNoProject, NO_PROJECT, type Project } from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { Check, ChevronsUpDown, FolderGit2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { openAddRepository } from "./addRepository.ts"
import { projectsAtom } from "./atoms.ts"
import { ProjectIcon } from "./ProjectIcon.tsx"

export function ProjectSwitcher({
  current,
  className,
  iconClassName = "size-4",
}: {
  readonly current: Project | undefined
  readonly className?: string
  readonly iconClassName?: string
}) {
  const projects = useAtomValue(projectsAtom)
  const navigate = useNavigate()
  const list = AsyncResult.isSuccess(projects) ? projects.value : []

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className={cn("min-w-0 gap-2 px-2", className)}>
          {current === undefined ? (
            <FolderGit2 className="text-muted-foreground" />
          ) : (
            <ProjectIcon project={current} className={iconClassName} />
          )}
          <span className="truncate">
            {current === undefined
              ? "Add a repository"
              : isNoProject(current.id)
                ? "without a project"
                : current.name}
          </span>
          <ChevronsUpDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          New thread in
        </DropdownMenuLabel>
        {[...list, NO_PROJECT].map((project) => (
          <DropdownMenuItem
            key={project.id}
            onSelect={() => void navigate({ to: "/", search: { project: project.id } })}
          >
            <ProjectIcon project={project} className="size-4" />
            <span className="truncate">{project.name}</span>
            {project.id === current?.id && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={openAddRepository}>
          <Plus />
          Add repository
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
