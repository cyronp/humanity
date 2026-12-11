import { useAtomSet } from "@effect/atom-react"
import { formatSpan, type SessionId, type TimeSpent } from "@humanity/contracts"
import { Exit } from "effect"
import { type ReactNode, useState } from "react"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { timeSpentAtom } from "./atoms.ts"

export function TimeSpentTooltip({
  sessionId,
  children,
}: {
  readonly sessionId: SessionId
  readonly children: ReactNode
}) {
  const load = useAtomSet(timeSpentAtom, { mode: "promiseExit" })
  const [time, setTime] = useState<{ readonly sessionId: string; readonly time: TimeSpent }>()
  const shown = time?.sessionId === sessionId ? time.time : undefined
  return (
    <Tooltip
      onOpenChange={(open) => {
        if (!open) return
        void load({ payload: { sessionId } }).then((exit) => {
          if (Exit.isSuccess(exit)) setTime({ sessionId, time: exit.value })
        })
      }}
    >
      <TooltipTrigger asChild>
        <span tabIndex={0} className="cursor-default">
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        {shown === undefined
          ? "Reading where the time went…"
          : `Agent worked ${formatSpan(shown.workingMs)} · waited on you ${formatSpan(
              shown.waitingMs,
            )} · idle ${formatSpan(shown.idleMs)}`}
      </TooltipContent>
    </Tooltip>
  )
}
