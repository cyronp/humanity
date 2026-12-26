import { useAtomValue } from "@effect/atom-react"
import type { ProjectId, SessionId } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import type { ReactNode } from "react"
import { ThreadAnchor } from "@/features/panes/ThreadAnchor"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import { useProject } from "@/features/projects/useProject"
import { allSessionsAtom } from "./atoms.ts"

export function ThreadMention({
  projectId,
  sessionId,
  children,
}: {
  readonly projectId: ProjectId
  readonly sessionId: SessionId
  readonly children?: ReactNode
}) {
  const sessions = useAtomValue(allSessionsAtom)
  const project = useProject(projectId)
  const session = AsyncResult.isSuccess(sessions)
    ? sessions.value.find((candidate) => candidate.id === sessionId)
    : undefined
  const name = AsyncResult.isSuccess(project) ? (project.value?.name ?? "") : ""
  return (
    <ThreadAnchor
      thread={{ projectId, id: sessionId }}
      {...(name === "" ? {} : { title: `Thread in ${name}. Alt+click to open beside` })}
      className="wrap-anywhere rounded-sm font-medium text-file-ref underline decoration-file-ref/30 underline-offset-4 outline-hidden transition-colors hover:decoration-file-ref focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ProjectIcon
        project={{ id: projectId, name }}
        className="mr-1 inline-flex size-[1.1em] align-[-0.15em]"
      />
      {session?.title ?? children}
    </ThreadAnchor>
  )
}
