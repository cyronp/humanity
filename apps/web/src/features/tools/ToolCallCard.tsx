import type { TranscriptApproval, ToolCall } from "@humanity/contracts"
import { useAtomValue } from "@effect/atom-react"
import { liveToolsAtom } from "@/features/session/atoms"
import { AsyncResult } from "effect/reactivity"
import { cn } from "cn"
import type { ReactNode } from "react"
import { useUiPreferences } from "@/lib/uiPreferences"
import { findRenderer, stepStateOf, type ToolCallProps } from "./registry.ts"
import { toolRenderers } from "./renderers/index.ts"
import { StepRow } from "./StepRow.tsx"

export function ToolCallCard({
  toolName,
  input,
  call,
  approval,
  worktreePath,
  live,
  nested,
}: {
  readonly toolName: string
  readonly input: unknown
  readonly call: ToolCall | undefined
  readonly approval?: TranscriptApproval | undefined
  readonly worktreePath?: string | undefined
  readonly live: boolean
  readonly nested?: ReactNode
}) {
  const [{ expandToolCalls }] = useUiPreferences()
  const state = stepStateOf(call, approval, live)
  const props: ToolCallProps = { toolName, input, call, approval, worktreePath, state, nested }
  const { Icon, Summary, Detail, hasDetail } = findRenderer(toolRenderers, toolName, input)
  return (
    <StepRow
      icon={<Icon {...props} />}
      label={<Summary {...props} />}
      after={<Outcome approval={approval} state={state} />}
      running={state === "running"}
      failed={state === "failed"}
      startOpen={expandToolCalls || (nested !== undefined && state === "running")}
    >
      {hasDetail?.(props) === false ? undefined : (
        <div className="text-xs">
          {call?.status === "running" && live ? (
            <LiveDetail {...props} call={call} />
          ) : (
            <Detail {...props} />
          )}
        </div>
      )}
    </StepRow>
  )
}

function LiveDetail(props: ToolCallProps & { readonly call: ToolCall }) {
  const { call } = props
  const output = useAtomValue(liveToolsAtom(call.sessionId, call.toolUseId))
  const content = AsyncResult.isSuccess(output) ? output.value.get(call.toolUseId) : undefined
  const current =
    content === undefined
      ? call
      : { ...call, output: { toolUseId: call.toolUseId, content, isError: false } }
  const { Detail } = findRenderer(toolRenderers, props.toolName, props.input)
  return <Detail {...props} call={current} />
}

const OUTCOME_LABEL: Record<string, string> = {
  pending: "waiting for you",
  applied: "applied",
  partially_applied: "partially applied",
  rejected: "rejected",
  expired: "expired",
  allowed: "allowed",
  denied: "denied",
  failed: "failed",
}

const outcomeOf = (approval: TranscriptApproval | undefined, state: ToolCallProps["state"]) =>
  state === "failed"
    ? "failed"
    : approval === undefined
      ? state === "denied"
        ? "denied"
        : undefined
      : approval._tag === "change"
        ? approval.change.status
        : approval.confirmation.status

function Outcome({
  approval,
  state,
}: {
  readonly approval: TranscriptApproval | undefined
  readonly state: ToolCallProps["state"]
}) {
  const outcome = outcomeOf(approval, state)
  if (outcome === undefined) return null
  return (
    <span
      className={cn(
        "shrink-0 text-xs",
        outcome === "pending" && "font-medium text-warning",
        (outcome === "rejected" || outcome === "denied" || outcome === "failed") &&
          "text-destructive",
        (outcome === "partially_applied" || outcome === "expired") && "text-warning",
      )}
    >
      {OUTCOME_LABEL[outcome] ?? outcome}
    </span>
  )
}
