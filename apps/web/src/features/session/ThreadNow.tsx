import {
  acceptsMessages,
  checksMessage,
  formatDuration,
  type QueuedMessage,
  RESUME_MESSAGE,
  type Session,
  type ThreadGoal,
  type ToolCall,
} from "@humanity/contracts"
import { CircleAlert, RotateCcw } from "lucide-react"
import { checksLabel, type InsertBlock } from "@/features/chat/blocks"
import { GoalLine } from "@/features/chat/Goal"
import { NowAction, NowLine } from "@/features/chat/NowLine"
import { QueuedMessages } from "@/features/chat/QueuedMessages"
import { showTerminal } from "@/features/terminal/showTerminal"
import { useTool } from "@/features/workflow/useWorkflow"
import { useClaimed } from "@/lib/claims"
import { useConnectionLost } from "@/lib/connectionNotice"
import { useAction } from "@/lib/useAction"
import type { ThreadActivity } from "./activity.ts"
import { ActivityLines } from "./ActivityLines.tsx"
import { sendMessageAtom } from "./atoms.ts"
import { checksBarClaims, failedResults, setChecksState, useChecksState } from "./checks.ts"
import { isBusy } from "./state.ts"
import { StuckLine } from "./StuckLine.tsx"
import { WatchLine } from "./WatchLine.tsx"
import { reportFailure } from "./threadFailure.ts"

export function ThreadNow({
  session,
  goal,
  stoppedByRestart,
  activity,
  toolCalls,
  queued,
  checksShown,
  onInsert,
  onSwitchModel,
  onDone,
}: {
  readonly session: Session
  readonly goal: ThreadGoal | null | undefined
  readonly stoppedByRestart: boolean
  readonly activity: ThreadActivity
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly queued: ReadonlyArray<QueuedMessage>
  readonly checksShown: boolean
  readonly onInsert: InsertBlock | undefined
  readonly onSwitchModel: (() => void) | undefined
  readonly onDone: () => void
}) {
  const busy = isBusy(session.status)
  const open = acceptsMessages(session)
  const noticesStuck = useTool("stuck")
  return (
    <>
      <div className="@container/now flex min-w-0 flex-col gap-1 empty:hidden">
        {open && !checksShown && <ChecksFailedLine sessionId={session.id} onInsert={onInsert} />}
        {goal != null && <GoalLine sessionId={session.id} goal={goal} busy={busy} />}
        {goal == null && stoppedByRestart && !busy && <ResumeLine session={session} />}
        {open && <WatchLine sessionId={session.id} />}
        <ActivityLines sessionId={session.id} activity={activity} />
        {open && noticesStuck && (
          <StuckLine session={session} toolCalls={toolCalls} onSwitch={onSwitchModel} />
        )}
      </div>
      <QueuedMessages
        sessionId={session.id}
        provider={session.provider}
        busy={busy}
        queued={queued}
        onDone={onDone}
      />
    </>
  )
}

function ResumeLine({ session }: { readonly session: Session }) {
  const send = useAction(sendMessageAtom)
  const lost = useConnectionLost()
  const resume = async () =>
    reportFailure(
      session.id,
      "Not sent.",
      await send.run({ payload: { sessionId: session.id, text: RESUME_MESSAGE } }),
    )
  return (
    <NowLine icon={<RotateCcw />} title="The agent stopped midway.">
      <NowAction disabled={send.pending || lost} onClick={() => void resume()}>
        Resume
      </NowAction>
    </NowLine>
  )
}

function ChecksFailedLine({
  sessionId,
  onInsert,
}: {
  readonly sessionId: string
  readonly onInsert: InsertBlock | undefined
}) {
  const state = useChecksState(sessionId)
  const shownInPanel = useClaimed(checksBarClaims(sessionId))
  if (shownInPanel || state?._tag !== "done") return null
  const { results } = state
  const failed = failedResults(results)
  const [first] = failed
  if (first === undefined) return null
  const { terminalId } = first
  const took = (durationMs: number | null) =>
    durationMs === null ? undefined : formatDuration(durationMs)
  return (
    <NowLine
      icon={<CircleAlert />}
      tone="critical"
      title={
        failed.length === 1
          ? `${first.suite} failed`
          : `${failed.length} of ${results.length} checks failed`
      }
      detail={
        failed.length === 1
          ? took(first.durationMs)
          : failed.map((each) => `${each.suite} ${took(each.durationMs) ?? ""}`.trim()).join(", ")
      }
    >
      {onInsert !== undefined && (
        <NowAction
          title="Adds the output to your message"
          onClick={() => {
            onInsert(checksMessage(results), checksLabel(results))
            setChecksState(sessionId, undefined)
          }}
        >
          Fix it
        </NowAction>
      )}
      {terminalId !== null && (
        <NowAction onClick={() => showTerminal(sessionId, terminalId)}>Terminal</NowAction>
      )}
      <NowAction onClick={() => setChecksState(sessionId, undefined)}>Dismiss</NowAction>
    </NowLine>
  )
}
