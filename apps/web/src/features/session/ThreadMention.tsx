import { useAtomValue } from "@effect/atom-react"
import type { ProjectId, SessionId } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import type { ReactNode } from "react"
import { LinkHover } from "@/features/chat/LinkHover"
import { ThreadAnchor } from "@/features/panes/ThreadAnchor"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { useProject } from "@/features/projects/useProject"
import { allSessionsAtom } from "./atoms.ts"
import { ThreadHoverCard } from "./ThreadHoverCard.tsx"

export const useMentionedThread = (projectId: ProjectId, sessionId: SessionId) => {
  const sessions = useAtomValue(allSessionsAtom)
  const project = useProject(projectId)
  return {
    session: AsyncResult.isSuccess(sessions)
      ? sessions.value.find((candidate) => candidate.id === sessionId)
      : undefined,
    project: AsyncResult.isSuccess(project) ? (project.value ?? undefined) : undefined,
  }
}

export function ThreadMention({
  projectId,
  sessionId,
  children,
}: {
  readonly projectId: ProjectId
  readonly sessionId: SessionId
  readonly children?: ReactNode
}) {
  const { session, project } = useMentionedThread(projectId, sessionId)
  const anchor = (
    <ThreadAnchor
      thread={{ projectId, id: sessionId }}
      className="wrap-anywhere rounded-sm font-medium text-file-ref underline decoration-file-ref/30 underline-offset-4 outline-hidden transition-colors hover:decoration-file-ref focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ProjectIcon
        project={{ id: projectId, name: project?.name ?? "" }}
        className="mr-1 inline-flex size-[1.1em] align-[-0.15em]"
      />
      {session?.title ?? children}
    </ThreadAnchor>
  )
  if (session === undefined || project === undefined) return anchor
  return (
    <LinkHover card={<ThreadHoverCard session={session} project={project} />}>{anchor}</LinkHover>
  )
}
