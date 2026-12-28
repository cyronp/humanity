import { useAtomValue } from "@effect/atom-react"
import { isNoProject, type Project } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { Laptop } from "lucide-react"
import { type CSSProperties, useState } from "react"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { projectIconAtom } from "./atoms.ts"

const MAX_ASPECT = 1.6

const hueOf = (name: string) => {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 360
  return hash
}

interface ProjectIconProps {
  readonly project: Pick<Project, "id" | "name">
  readonly className?: string | undefined
}

export const NoProjectIcon = Laptop

export function ProjectIcon({ project, className }: ProjectIconProps) {
  return isNoProject(project.id) ? (
    <NoProjectIcon
      aria-hidden="true"
      className={cn("size-5 shrink-0 text-muted-foreground", className)}
    />
  ) : (
    <OwnIcon project={project} className={className} />
  )
}

function OwnIcon({ project, className }: ProjectIconProps) {
  const result = useAtomValue(projectIconAtom(project.id))
  const icon = AsyncResult.isSuccess(result) ? result.value : null
  const [wide, setWide] = useState(false)

  return (
    <Avatar
      aria-hidden="true"
      className={cn("size-5 after:hidden", className)}
      style={{ "--project-hue": hueOf(project.name) } as CSSProperties}
    >
      {icon !== null && !wide && (
        <AvatarImage
          src={`data:${icon.mimeType};base64,${icon.base64}`}
          alt=""
          draggable={false}
          className="rounded-none object-contain"
          onLoad={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget
            const ratio =
              Math.max(naturalWidth, naturalHeight) /
              Math.max(1, Math.min(naturalWidth, naturalHeight))
            if (ratio > MAX_ASPECT) setWide(true)
          }}
        />
      )}
      <AvatarFallback className="bg-[oklch(0.9_0.06_var(--project-hue))] text-2xs font-semibold text-[oklch(0.35_0.08_var(--project-hue))] uppercase dark:bg-[oklch(0.35_0.06_var(--project-hue))] dark:text-[oklch(0.92_0.05_var(--project-hue))]">
        {project.name.trim().charAt(0) || "?"}
      </AvatarFallback>
    </Avatar>
  )
}
