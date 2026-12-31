import type { Session } from "@humanity/contracts"
import { Link } from "@tanstack/react-router"
import type { MouseEvent, ReactNode, Ref } from "react"
import { useOpenBeside } from "./openBeside.ts"

export function ThreadAnchor({
  thread,
  onClick,
  ...props
}: {
  readonly thread: Pick<Session, "id" | "projectId">
  readonly title?: string
  readonly className?: string
  readonly ref?: Ref<HTMLAnchorElement>
  readonly onClick?: (event: MouseEvent) => void
  readonly children: ReactNode
}) {
  const openBeside = useOpenBeside()
  return (
    <Link
      to="/projects/$projectId/sessions/$sessionId"
      params={{ projectId: thread.projectId, sessionId: thread.id }}
      onClick={(event) => {
        onClick?.(event)
        if (!event.altKey) return
        event.preventDefault()
        openBeside(thread)
      }}
      {...props}
    />
  )
}
