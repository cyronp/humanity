import { useAtomValue } from "@effect/atom-react"
import { plural, type Session, type ThreadReports } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { CircleCheck, CirclePause, GitPullRequest } from "lucide-react"
import { useOpenBeside } from "@/features/panes/openBeside"
import { allSessionsAtom } from "@/features/session/atoms"
import { useThreadTelemetry } from "@/features/telemetry/atoms"

export const reportsTitle = ({ threads }: ThreadReports): string => {
  const finished = threads.filter((thread) => thread.finished).length
  const stopped = threads.length - finished
  if (stopped === 0) return `${plural(finished, "thread")} finished`
  if (finished === 0) return `${plural(stopped, "thread")} stopped`
  return `${plural(finished, "thread")} finished, ${stopped} stopped`
}

/** One quiet line for the threads that reported back, in place of a message per thread. */
export function TeamReports({ reports }: { readonly reports: ThreadReports | undefined }) {
  const sessions = useAtomValue(allSessionsAtom)
  if (reports === undefined) return null
  const all = AsyncResult.isSuccess(sessions) ? sessions.value : []
  return (
    <div className="flex flex-col gap-1 py-1 text-2sm text-muted-foreground">
      <div role="separator" className="flex items-center gap-3 pb-0.5 text-xs">
        <span className="h-px min-w-4 flex-1 bg-border" />
        {reportsTitle(reports)}
        <span className="h-px min-w-4 flex-1 bg-border" />
      </div>
      {reports.threads.map(({ id, finished }) => {
        const session = all.find((each) => each.id === id)
        return session === undefined ? null : (
          <Report key={id} session={session} finished={finished} />
        )
      })}
    </div>
  )
}

function Report({ session, finished }: { readonly session: Session; readonly finished: boolean }) {
  const openBeside = useOpenBeside()
  const telemetry = useThreadTelemetry(session.id)
  const pullRequest = telemetry?.pullRequest?.own === true ? telemetry.pullRequest : undefined
  const changed = telemetry?.toReview
  return (
    <button
      type="button"
      className="flex max-w-full min-w-0 cursor-pointer items-center gap-2 self-start rounded-sm text-left outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      onClick={() => openBeside(session)}
    >
      {finished ? (
        <CircleCheck aria-hidden className="size-3.5 shrink-0 text-success" />
      ) : (
        <CirclePause aria-hidden className="size-3.5 shrink-0 text-paused" />
      )}
      {!finished && <span className="sr-only">Stopped: </span>}
      <span className="truncate text-foreground">{session.title}</span>
      {pullRequest !== undefined && (
        <span className="flex shrink-0 items-center gap-1 tabular-nums">
          <GitPullRequest aria-hidden className="size-3" />
          <span className="sr-only">Pull request </span>
          {pullRequest.number}
        </span>
      )}
      {changed != null && changed.files > 0 && (
        <span className="shrink-0 tabular-nums">
          +{changed.additions} −{changed.deletions}
        </span>
      )}
    </button>
  )
}
