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
import { Button } from "@/components/ui/button"
import { setProjectSettingsAtom } from "@/features/projects/atoms"
import { budgetAtom, sendQueuedNowAtom } from "@/features/session/atoms"
import { openSettings } from "@/features/settings/settings"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { NARROW_HIDDEN, ShelfError, ShelfRow } from "./ComposerShelf.tsx"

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
        label="Spend cap reached"
        title={
          first === undefined
            ? "The next message waits for a higher cap."
            : "Paused before the next turn."
        }
        detail={budgetMessage(status)}
        wrap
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
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={save.pending || sendNow.pending}
          title={
            first === undefined
              ? "Raise this project's cap"
              : "Raise this project's cap and send the message that waits"
          }
          onClick={() => void raise()}
        >
          Raise to {formatBudget(status.unit, next)}
        </Button>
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
