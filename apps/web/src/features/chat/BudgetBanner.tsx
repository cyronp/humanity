import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import {
  budgetMessage,
  formatBudget,
  type Project,
  type QueuedMessage,
  raisedCap,
  type SessionId,
  withRaisedCap,
} from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Gauge } from "lucide-react"
import { useEffect } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { setProjectSettingsAtom } from "@/features/projects/atoms"
import { budgetAtom, sendQueuedNowAtom } from "@/features/session/atoms"
import { openSettings } from "@/features/settings/settings"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"

export function BudgetBanner({
  sessionId,
  project,
  queued,
  usage,
}: {
  readonly sessionId: SessionId
  readonly project: Project
  readonly queued: ReadonlyArray<QueuedMessage>
  readonly usage: unknown
}) {
  const atom = budgetAtom(sessionId)
  const result = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  const save = useAction(setProjectSettingsAtom)
  const sendNow = useAction(sendQueuedNowAtom)

  useEffect(() => {
    refresh()
  }, [refresh, usage, queued.length])

  const status = AsyncResult.isSuccess(result) ? result.value : null
  if (status === null) return null
  const next = raisedCap(status)
  const first = queued[0]

  const raise = async () => {
    const saved = await save.run({
      payload: {
        projectId: project.id,
        settings: {
          ...project.settings,
          spendCaps: withRaisedCap(project.settings.spendCaps, status, next),
        },
      },
      reactivityKeys: [keys.projects, keys.budget(sessionId)],
    })
    if (Exit.isSuccess(saved) && first !== undefined) {
      await sendNow.run({ payload: { sessionId, queuedId: first.id } })
    }
  }
  const error = save.error ?? sendNow.error
  const percent = Math.min(100, Math.round((status.spent / status.cap) * 100))

  return (
    <div
      role="status"
      aria-label="Spend cap reached"
      className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2.5 text-sm backdrop-blur-sm"
    >
      <div className="flex flex-wrap items-center gap-3">
        <Gauge className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="font-medium">
            {first === undefined
              ? "The next message waits for a higher cap"
              : "Paused before the next turn"}
          </p>
          <p className="text-xs text-muted-foreground">{budgetMessage(status)}</p>
          <div
            className="h-1 w-full max-w-72 overflow-hidden rounded-full bg-amber-500/15"
            aria-hidden="true"
          >
            <div className="h-full rounded-full bg-amber-500" style={{ width: `${percent}%` }} />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => openSettings("projects", project.id)}>
            Edit caps
          </Button>
          <Button size="sm" disabled={save.pending || sendNow.pending} onClick={() => void raise()}>
            {first === undefined
              ? `Raise cap to ${formatBudget(status.unit, next)}`
              : `Raise cap to ${formatBudget(status.unit, next)} & continue`}
          </Button>
        </div>
      </div>
      {error !== undefined && <ErrorNote title="The cap was not raised" message={error} />}
    </div>
  )
}
