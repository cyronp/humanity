import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import {
  type BudgetStatus,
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
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { setProjectSettingsAtom } from "@/features/projects/atoms"
import { budgetAtom, sendQueuedNowAtom } from "@/features/session/atoms"
import { openSettings } from "@/features/settings/settings"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { NARROW_HIDDEN, ShelfError, ShelfRow } from "./ComposerShelf.tsx"

export const spentLine = ({ scope, unit, spent, cap }: BudgetStatus): string =>
  `${formatBudget(unit, spent)} of ${scope === "thread" ? "this thread's" : "today's"} ${formatBudget(unit, cap)} is used.`

export function BudgetRow({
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
  const first = queued.find((message) => message.sendAt === undefined)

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

  return (
    <>
      <ShelfRow
        icon={<Gauge />}
        tone="warning"
        urgency="blocked"
        label="Spend cap reached"
        title="Paused."
        detail={spentLine(status)}
      >
        <Button
          type="button"
          variant="muted"
          size="xs"
          className={NARROW_HIDDEN}
          onClick={() => openSettings("projects", project.id)}
        >
          Edit caps
        </Button>
        <Hint label={first === undefined ? "Raise this project's cap" : "Raise the cap and send"}>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={save.pending || sendNow.pending}
            onClick={() => void raise()}
          >
            Raise to {formatBudget(status.unit, next).replace(/\.00$/, "")}
          </Button>
        </Hint>
      </ShelfRow>
      <ShelfError
        title={save.error === undefined ? "The message was not sent." : "The cap was not raised."}
        message={save.error ?? sendNow.error}
        onDismiss={() => {
          save.setError(undefined)
          sendNow.setError(undefined)
        }}
      />
    </>
  )
}
