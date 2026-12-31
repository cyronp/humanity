import { type SessionId, todoNow, todoProgress, todoStep } from "@humanity/contracts"
import { ListTodo, LoaderCircle, SquareTerminal } from "lucide-react"
import { useState } from "react"
import { Checklist } from "@/features/chat/Checklist"
import { NowAction, NowLine } from "@/features/chat/NowLine"
import { formatWorked } from "@/features/chat/turns"
import { StepRow } from "@/features/tools/StepRow"
import { useNow } from "@/lib/elapsed"
import { useAction } from "@/lib/useAction"
import { besideTurn, runningItems, type ThreadActivity } from "./activity.ts"
import { stopTaskAtom } from "./atoms.ts"
import { reportFailure } from "./threadFailure.ts"

const SHOWN = 3

export function ActivityLines({
  sessionId,
  activity,
}: {
  readonly sessionId: SessionId
  readonly activity: ThreadActivity
}) {
  const { plan, tasks, calls } = activity
  const progress = plan === undefined ? undefined : todoProgress(plan.items)
  return (
    <>
      {plan !== undefined && progress !== undefined && (
        <StepRow
          icon={<ListTodo />}
          label={
            <>
              <span className="font-medium text-foreground">
                {progress.current === undefined ? todoStep(progress) : `Step ${todoStep(progress)}`}
              </span>{" "}
              {todoNow(progress)}
            </>
          }
        >
          <Checklist items={plan.items} className="text-2sm" />
        </StepRow>
      )}
      {(tasks.length > 0 || calls.length > 0) && (
        <RunningLines sessionId={sessionId} activity={activity} />
      )}
    </>
  )
}

function RunningLines({
  sessionId,
  activity,
}: {
  readonly sessionId: SessionId
  readonly activity: ThreadActivity
}) {
  const now = useNow(1000)
  const [all, setAll] = useState(false)
  const stop = useAction(stopTaskAtom)
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set())
  const items = besideTurn(runningItems(activity, now))
  const shown = all ? items : items.slice(0, SHOWN)

  const stopOne = async (taskId: string) => {
    setStopping((current) => new Set(current).add(taskId))
    const exit = await stop.run({ payload: { sessionId, taskId } })
    reportFailure(sessionId, "It is still running.", exit)
    setStopping((current) => new Set([...current].filter((id) => id !== taskId)))
  }

  return (
    <>
      {shown.map(({ key, kind, title, detail, startedAt, taskId }) => (
        <NowLine
          key={key}
          role="group"
          label={`Running: ${title}`}
          icon={kind === "command" ? <SquareTerminal /> : <LoaderCircle />}
          detail={detail === undefined ? title : `${title}, ${detail}`}
          after={formatWorked(now - Date.parse(startedAt))}
        >
          {taskId === undefined ? undefined : (
            <NowAction
              aria-label={`Stop ${title}`}
              disabled={stopping.has(taskId)}
              onClick={() => void stopOne(taskId)}
            >
              {stopping.has(taskId) ? "Stopping…" : "Stop"}
            </NowAction>
          )}
        </NowLine>
      ))}
      {items.length > SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="ml-6 min-h-6 cursor-pointer self-start rounded-sm text-2sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {all ? "Show fewer" : `${items.length - SHOWN} more running`}
        </button>
      )}
    </>
  )
}
