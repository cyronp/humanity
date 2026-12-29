import {
  acceptsMessages,
  checksMessage,
  formatDuration,
  type Project,
  PROVIDER_NAMES,
  type QueuedMessage,
  type Session,
  type SessionUsage,
  type ToolCall,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import {
  Archive,
  ArrowLeftRight,
  ArrowRight,
  CircleAlert,
  Gauge,
  RotateCcw,
  SquareTerminal,
  X,
} from "lucide-react"
import { useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { checksLabel, type InsertBlock } from "@/features/chat/blocks"
import { BudgetRow } from "@/features/chat/BudgetRow"
import { NARROW_HIDDEN, ShelfError, ShelfRow } from "@/features/chat/ComposerShelf"
import { QueuedMessages } from "@/features/chat/QueuedMessages"
import { showTerminal } from "@/features/terminal/showTerminal"
import { useClaimed } from "@/lib/claims"
import { useClaimConnectionNotice, useConnectionLost } from "@/lib/connectionNotice"
import { useAction } from "@/lib/useAction"
import { useTool } from "@/features/workflow/useWorkflow"
import { ActivityRow } from "./ActivityRow.tsx"
import { startFreshAtom } from "./atoms.ts"
import { checksBarClaims, failedResults, setChecksState, useChecksState } from "./checks.ts"
import { CliRow } from "./CliRow.tsx"
import { LimitHandoffDialog } from "./LimitHandoffDialog.tsx"
import { isBusy } from "./state.ts"
import { StuckRow } from "./StuckRow.tsx"
import { contextPercentUsed, formatWhen, type UsageLimit } from "./usage.ts"

export interface ComposerActions {
  readonly insert: InsertBlock
  readonly edit: (text: string, files: ReadonlyArray<File>) => void
  readonly focus: () => void
  readonly openModelPicker: () => void
}

export function ThreadRows({
  session,
  project,
  queued,
  usage,
  limit,
  exhausted = false,
  toolCalls,
  actions,
}: {
  readonly session: Session
  readonly project: Project
  readonly queued: ReadonlyArray<QueuedMessage>
  readonly usage: SessionUsage
  readonly limit?: UsageLimit | undefined
  /** The provider said the plan is used up, not only that it is busy. */
  readonly exhausted?: boolean
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly actions?: ComposerActions | undefined
}) {
  const busy = isBusy(session.status)
  const open = acceptsMessages(session)
  const noticesStuck = useTool("stuck")
  return (
    <>
      <ReconnectingRow />
      {actions !== undefined && !open && <EndedRow session={session} />}
      {session.cliSince != null && <CliRow session={session} />}
      {actions !== undefined && open && limit !== undefined && (
        <LimitRow
          session={session}
          limit={limit}
          exhausted={exhausted}
          onSwitch={actions.openModelPicker}
        />
      )}
      {open && noticesStuck && (
        <StuckRow
          session={session}
          toolCalls={toolCalls}
          onSwitch={actions === undefined ? undefined : actions.openModelPicker}
        />
      )}
      <BudgetRow sessionId={session.id} project={project} queued={queued} usage={usage} />
      {actions !== undefined && open && (
        <>
          <ContextRow session={session} usage={usage} busy={busy} onDone={actions.focus} />
          <ChecksRow sessionId={session.id} onInsert={actions.insert} />
        </>
      )}
      <ActivityRow sessionId={session.id} />
      <QueuedMessages
        sessionId={session.id}
        provider={session.provider}
        busy={busy}
        queued={queued}
        onEdit={actions?.edit}
        onDone={actions?.focus}
      />
    </>
  )
}

function ReconnectingRow() {
  useClaimConnectionNotice()
  if (!useConnectionLost()) return null
  return (
    <ShelfRow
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
    <ShelfRow icon={<Archive />} title="This thread has ended.">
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
    <ShelfRow
      icon={<Gauge />}
      tone="warning"
      title={`${PROVIDER_NAMES[session.provider]} limit reached.`}
      detail={
        limit.resetsAt === null
          ? "Pick another model, or try again later."
          : `Resets at ${formatWhen(limit.resetsAt)}. What you send now goes then.`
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
          <LimitHandoffDialog session={session} open={reviewing} onOpenChange={setReviewing} />
        </>
      ) : (
        <Button type="button" variant="outline" size="xs" onClick={onSwitch}>
          <ArrowLeftRight />
          Other model
        </Button>
      )}
    </ShelfRow>
  )
}

const NEARLY_FULL = 90

function ContextRow({
  session,
  usage,
  busy,
  onDone,
}: {
  readonly session: Session
  readonly usage: SessionUsage
  readonly busy: boolean
  readonly onDone: () => void
}) {
  const fresh = useAction(startFreshAtom)
  const [dismissed, setDismissed] = useState<string | null>()
  const used = usage.context === null ? 0 : contextPercentUsed(usage.context)
  if (used < NEARLY_FULL || dismissed === session.sdkSessionId) return null
  const start = async () => {
    await fresh.run({ payload: { sessionId: session.id } })
    onDone()
  }
  return (
    <>
      <ShelfRow
        icon={<CircleAlert />}
        tone="critical"
        title={`${Math.round(100 - used)}% of the context left.`}
        detail="The agent will soon forget the start."
      >
        {!busy && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={fresh.pending}
            title="Start over with Humanity's record of this thread, sent with your next message"
            onClick={() => void start()}
          >
            <RotateCcw />
            Fresh session
          </Button>
        )}
        <IconButton
          type="button"
          variant="muted"
          size="icon-xs"
          label="Dismiss"
          onClick={() => {
            setDismissed(session.sdkSessionId)
            onDone()
          }}
        >
          <X />
        </IconButton>
      </ShelfRow>
      <ShelfError
        title="The session was not started over."
        message={fresh.error}
        onDismiss={() => fresh.setError(undefined)}
      />
    </>
  )
}

function ChecksRow({
  sessionId,
  onInsert,
}: {
  readonly sessionId: string
  readonly onInsert: InsertBlock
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
    durationMs === null ? "" : formatDuration(durationMs)
  return (
    <ShelfRow
      icon={<CircleAlert />}
      tone="critical"
      title={
        results.length === 1
          ? `${first.suite} failed.`
          : `${failed.length} of ${results.length} checks failed.`
      }
      detail={
        results.length === 1
          ? took(first.durationMs)
          : failed.map((each) => `${each.suite} ${took(each.durationMs)}`.trim()).join(", ")
      }
    >
      {terminalId !== null && (
        <Button
          type="button"
          variant="muted"
          size="xs"
          className={NARROW_HIDDEN}
          onClick={() => showTerminal(sessionId, terminalId)}
        >
          <SquareTerminal />
          Terminal
        </Button>
      )}
      <Button
        type="button"
        variant="outline"
        size="xs"
        title="Put the failing output in your message, folded"
        onClick={() => {
          onInsert(checksMessage(results), checksLabel(results))
          setChecksState(sessionId, undefined)
        }}
      >
        Add to my message
      </Button>
      <IconButton
        type="button"
        variant="muted"
        size="icon-xs"
        label="Dismiss"
        onClick={() => setChecksState(sessionId, undefined)}
      >
        <X />
      </IconButton>
    </ShelfRow>
  )
}
