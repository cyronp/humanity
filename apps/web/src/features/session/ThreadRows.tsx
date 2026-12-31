import {
  acceptsMessages,
  type Project,
  PROVIDER_NAMES,
  type QueuedMessage,
  type Session,
  type SessionUsage,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { Archive, ArrowLeftRight, ArrowRight, Gauge } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { BudgetRow } from "@/features/chat/BudgetRow"
import { ShelfError, ShelfRow } from "@/features/chat/ComposerShelf"
import { useClaimConnectionNotice, useConnectionLost } from "@/lib/connectionNotice"
import { useTool } from "@/features/workflow/useWorkflow"
import { CliRow } from "./CliRow.tsx"
import { LimitHandoffDialog } from "./LimitHandoffDialog.tsx"
import { clearFailure, useThreadFailure } from "./threadFailure.ts"
import { formatWhen, type UsageLimit } from "./usage.ts"

export function ThreadRows({
  session,
  project,
  queued,
  usage,
  limit,
  exhausted = false,
  onSwitchModel,
}: {
  readonly session: Session
  readonly project: Project
  readonly queued: ReadonlyArray<QueuedMessage>
  readonly usage: SessionUsage
  readonly limit?: UsageLimit | undefined
  readonly exhausted?: boolean
  readonly onSwitchModel?: (() => void) | undefined
}) {
  const open = acceptsMessages(session)
  return (
    <>
      <ReconnectingRow />
      {onSwitchModel !== undefined && !open && <EndedRow session={session} />}
      {session.cliSince != null && <CliRow session={session} />}
      {onSwitchModel !== undefined && open && limit !== undefined && (
        <LimitRow session={session} limit={limit} exhausted={exhausted} onSwitch={onSwitchModel} />
      )}
      <BudgetRow sessionId={session.id} project={project} queued={queued} usage={usage} />
      <FailureRow sessionId={session.id} />
    </>
  )
}

function FailureRow({ sessionId }: { readonly sessionId: string }) {
  const failure = useThreadFailure(sessionId)
  if (failure === undefined) return null
  return (
    <ShelfError
      title={failure.title}
      message={failure.message}
      onDismiss={() => clearFailure(sessionId)}
    />
  )
}

function ReconnectingRow() {
  useClaimConnectionNotice()
  if (!useConnectionLost()) return null
  return (
    <ShelfRow
      urgency="offline"
      icon={<Spinner className="size-3.5" aria-hidden="true" />}
      title="Reconnecting to Humanity…"
      detail="Your draft is kept."
    />
  )
}

function EndedRow({ session }: { readonly session: Session }) {
  const navigate = useNavigate()
  const start = () =>
    void navigate({ to: "/", search: { project: session.projectId, draftOf: session.id } })
  return (
    <ShelfRow urgency="blocked" icon={<Archive />} title="This thread has ended.">
      <Button type="button" variant="outline" size="xs" onClick={start}>
        <ArrowRight />
        Start a new thread
      </Button>
    </ShelfRow>
  )
}

function LimitRow({
  session,
  limit,
  exhausted,
  onSwitch,
}: {
  readonly session: Session
  readonly limit: UsageLimit
  readonly exhausted: boolean
  readonly onSwitch: () => void
}) {
  const handsOff = useTool("limitHandoff")
  const [reviewing, setReviewing] = useState(false)
  const [waiting, setWaiting] = useState(false)
  return (
    <>
      <ShelfRow
        urgency="blocked"
        icon={<Gauge />}
        tone="warning"
        title={`${PROVIDER_NAMES[session.provider]} limit reached.`}
        detail={
          limit.resetsAt === null
            ? "Pick another model, or try again later."
            : `Resets at ${formatWhen(limit.resetsAt)}. Messages go then.`
        }
      >
        {handsOff && exhausted && !waiting ? (
          <>
            <Button type="button" variant="outline" size="xs" onClick={() => setReviewing(true)}>
              <ArrowRight />
              Review and continue
            </Button>
            <Button type="button" variant="muted" size="xs" onClick={() => setWaiting(true)}>
              Wait for reset
            </Button>
          </>
        ) : (
          <Button type="button" variant="outline" size="xs" onClick={onSwitch}>
            <ArrowLeftRight />
            Other model
          </Button>
        )}
      </ShelfRow>
      {handsOff && exhausted && (
        <LimitHandoffDialog session={session} open={reviewing} onOpenChange={setReviewing} />
      )}
    </>
  )
}
