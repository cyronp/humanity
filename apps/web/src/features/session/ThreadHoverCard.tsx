import { useAtomValue } from "@effect/atom-react"
import type { Project, Session } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { latestReplyAtom } from "@/features/chat/richAtoms"
import { useRunsOf } from "@/features/compare/useRuns"
import { ThreadCard } from "@/features/sidebar/ThreadCard"

export function ThreadHoverCard({
  session,
  project,
}: {
  readonly session: Session
  readonly project: Project
}) {
  const runs = useRunsOf(session)
  const reply = useAtomValue(latestReplyAtom(session.id))
  const said = AsyncResult.isSuccess(reply) ? reply.value : null
  return (
    <>
      <ThreadCard session={session} runs={runs} project={project} attention={undefined} placed />
      {said !== null && (
        <p className="line-clamp-4 border-t pt-2 wrap-anywhere text-muted-foreground">{said}</p>
      )}
    </>
  )
}
