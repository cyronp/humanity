import {
  type TranscriptApproval,
  type ChatMessage,
  type ConfirmationStatus,
  type PendingConfirmation,
  planIn,
  type ProposedPlan,
  type ToolCall,
} from "@humanity/contracts"

export type PlanState = "waiting" | "accepted" | "changes" | "kept" | "undecided"

export const PLAN_STATE_TEXT: Readonly<Record<PlanState, string | undefined>> = {
  waiting: undefined,
  accepted: "Accepted",
  changes: "Changes asked",
  kept: "Not accepted",
  undecided: "Not decided",
}

const OF_CONFIRMATION: Readonly<Record<ConfirmationStatus, PlanState>> = {
  pending: "waiting",
  allowed: "accepted",
  denied: "kept",
  expired: "undecided",
}

const OF_CALL: Readonly<Record<Exclude<ToolCall["status"], "running">, PlanState>> = {
  succeeded: "accepted",
  denied: "kept",
  failed: "kept",
}

export const planState = (
  request: PendingConfirmation | undefined,
  call: ToolCall | undefined,
  live: boolean,
): PlanState => {
  if (request !== undefined)
    return request.status === "denied" && request.comment !== undefined
      ? "changes"
      : OF_CONFIRMATION[request.status]
  if (call !== undefined && call.status !== "running") return OF_CALL[call.status]
  return live ? "waiting" : "undecided"
}

const samePlan = (confirmation: PendingConfirmation, plan: ProposedPlan): boolean => {
  const asked = planIn(confirmation.toolName, confirmation.input)
  return asked?.title === plan.title && asked.body === plan.body
}

export const planRequest = (
  toolUseId: string,
  plan: ProposedPlan,
  approvals: ReadonlyMap<string, TranscriptApproval>,
): PendingConfirmation | undefined => {
  const own = approvals.get(toolUseId)
  if (own?._tag === "confirmation") return own.confirmation
  return [...approvals.values()]
    .flatMap((approval) => (approval._tag === "confirmation" ? [approval.confirmation] : []))
    .findLast((confirmation) => samePlan(confirmation, plan))
}

export interface WaitingPlan {
  readonly confirmation: PendingConfirmation
  readonly plan: ProposedPlan
}

export const waitingPlan = (approvals: Iterable<TranscriptApproval>): WaitingPlan | undefined => {
  for (const approval of approvals) {
    if (approval._tag !== "confirmation" || approval.confirmation.status !== "pending") continue
    const { confirmation } = approval
    const plan = planIn(confirmation.toolName, confirmation.input)
    if (plan !== undefined) return { confirmation, plan }
  }
  return undefined
}

interface ShownPlan {
  readonly messageId: string
  readonly toolUseId: string
  readonly plan: ProposedPlan
}

export const plansIn = (messages: ReadonlyArray<ChatMessage>): ReadonlyArray<ShownPlan> =>
  messages.flatMap((message) => {
    const { content } = message
    if (content._tag !== "assistant" || content.parentToolUseId !== null) return []
    return content.blocks.flatMap((block) => {
      if (block._tag !== "tool_use") return []
      const plan = planIn(block.toolName, block.input)
      return plan === undefined ? [] : [{ messageId: message.id, toolUseId: block.toolUseId, plan }]
    })
  })

export const shownPlan = (
  plans: ReadonlyArray<ShownPlan>,
  confirmation: PendingConfirmation,
): ShownPlan | undefined =>
  plans.find((shown) => shown.toolUseId === confirmation.toolUseId) ??
  plans.findLast((shown) => samePlan(confirmation, shown.plan))
