import { useAtomValue } from "@effect/atom-react"
import {
  type TranscriptApproval,
  type ChatMessage,
  isPendingApproval,
  type ToolCall,
  type TurnChanges,
} from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { TriangleAlert } from "lucide-react"
import { memo, useMemo, useState } from "react"
import { Collapsible } from "@/components/ui/collapsible"
import { fileListAtom } from "@/features/files/atoms"
import { isCurrent } from "@/features/tools/registry"
import { SuggestedKeep } from "@/features/keep/KeptHere"
import { PlanCard } from "@/features/plans/PlanCard"
import { planRequest, planState } from "@/features/plans/plans"
import { VisualCard } from "@/features/visuals/VisualCard"
import { StepContent } from "@/features/tools/StepRow"
import { useFocusMode } from "@/features/focus/focusState"
import { useUiPreferences } from "@/lib/uiPreferences"
import { LocalChatImage } from "./ChatImage.tsx"
import { indexFiles, turnMediaOf } from "./chatLinks.ts"
import { Markdown } from "./Markdown.tsx"
import { useChatThread } from "./chatThread.ts"
import type { TurnEnd } from "./transcriptActions.ts"
import { AgentTeam } from "./AgentTeam.tsx"
import { TurnFooter } from "./TurnFooter.tsx"
import { TurnLine } from "./TurnLine.tsx"
import { LiveStep, StartedWith, stateOf, type StepContext, TurnSteps } from "./TurnTrace.tsx"
import { isToolStep, lastSaid, type Step, turnParts, workedMs } from "./turns.ts"

export interface AgentTurnProps {
  readonly latest?: boolean
  readonly messages: ReadonlyArray<ChatMessage>
  readonly startedAt: string
  readonly live: boolean
  readonly writing: boolean
  readonly thinkingDraft?: string | undefined
  readonly focused: boolean
  readonly findTool?: string | undefined
  readonly end: TurnEnd | undefined
  readonly changes?: TurnChanges | undefined
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly approvals: ReadonlyMap<string, TranscriptApproval>
  readonly worktreePath: string
  readonly latestPlan?: string | undefined
}

const sameMessages = (a: ReadonlyArray<ChatMessage>, b: ReadonlyArray<ChatMessage>) =>
  a.length === b.length && a.every((message, index) => message === b[index])

const sameTurnToolState = (
  messages: ReadonlyArray<ChatMessage>,
  aCalls: Readonly<Record<string, ToolCall>>,
  bCalls: Readonly<Record<string, ToolCall>>,
  aApprovals: ReadonlyMap<string, TranscriptApproval>,
  bApprovals: ReadonlyMap<string, TranscriptApproval>,
): boolean => {
  const callsSame = aCalls === bCalls
  const approvalsSame = aApprovals === bApprovals
  if (callsSame && approvalsSame) return true
  for (let i = 0; i < messages.length; i++) {
    const content = messages[i]!.content
    if (content._tag !== "assistant") continue
    for (let j = 0; j < content.blocks.length; j++) {
      const block = content.blocks[j]!
      if (block._tag !== "tool_use") continue
      const id = block.toolUseId
      if (!callsSame && aCalls[id] !== bCalls[id]) return false
      if (!approvalsSame && aApprovals.get(id) !== bApprovals.get(id)) return false
    }
  }
  return true
}

const sameTurn = (a: AgentTurnProps, b: AgentTurnProps) =>
  a.latest === b.latest &&
  a.startedAt === b.startedAt &&
  a.live === b.live &&
  a.writing === b.writing &&
  a.thinkingDraft === b.thinkingDraft &&
  a.focused === b.focused &&
  a.findTool === b.findTool &&
  a.changes === b.changes &&
  a.worktreePath === b.worktreePath &&
  a.latestPlan === b.latestPlan &&
  a.end?.reply === b.end?.reply &&
  a.end?.nextMessage?.id === b.end?.nextMessage?.id &&
  sameMessages(a.messages, b.messages) &&
  sameTurnToolState(a.messages, a.toolCalls, b.toolCalls, a.approvals, b.approvals)

const isPending = (
  approvals: ReadonlyMap<string, TranscriptApproval>,
  steps: ReadonlyArray<Step>,
) =>
  steps.some((step) => {
    if (!isToolStep(step)) return false
    const approval = approvals.get(step.toolUseId)
    return approval !== undefined && isPendingApproval(approval)
  })

export const AgentTurn = memo(function AgentTurn({
  messages,
  latest,
  startedAt,
  live,
  writing,
  thinkingDraft,
  focused,
  findTool,
  end,
  changes,
  toolCalls,
  approvals,
  worktreePath,
  latestPlan,
}: AgentTurnProps) {
  const [{ expandToolCalls }] = useUiPreferences()
  const parts = useMemo(() => turnParts(messages), [messages])
  const planned = useMemo(
    () =>
      new Map(
        parts.reply.flatMap((part) =>
          part._tag === "plan"
            ? [[part.toolUseId, planRequest(part.toolUseId, part.plan, approvals)] as const]
            : [],
        ),
      ),
    [approvals, parts.reply],
  )
  const planning = [...planned].some(
    ([id, request]) => planState(request, toolCalls[id], live) === "waiting",
  )
  const pending = useMemo(
    () =>
      [...planned.values()].some((request) => request?.status === "pending") ||
      isPending(approvals, parts.steps) ||
      [...parts.subagents.values()].some((steps) => isPending(approvals, steps)),
    [approvals, parts, planned],
  )
  const [chosen, setChosen] = useState<boolean>()
  // Focus mode folds every turn, and leaves alone which ones were open before it.
  const focusing = useFocusMode()
  const [chosenInFocus, setChosenInFocus] = useState<boolean>()
  const open = (focusing ? chosenInFocus : chosen) ?? (focused || (expandToolCalls && !focusing))
  const context: StepContext = {
    findTool,
    toolCalls,
    approvals,
    worktreePath,
    subagents: parts.subagents,
    live: live || pending,
  }
  const tools = parts.steps.filter(isToolStep)
  const thinking =
    live && !writing && !planning && !tools.some((tool) => isCurrent(stateOf(tool, context)))
  const last = parts.steps.at(-1)
  const liveThought =
    thinking && thinkingDraft !== undefined && thinkingDraft.trim() !== ""
      ? thinkingDraft
      : undefined
  const thought = liveThought ?? (thinking && last?._tag === "thinking" ? last.text : undefined)
  const steps = useMemo(
    () =>
      liveThought === undefined && thought !== undefined ? parts.steps.slice(0, -1) : parts.steps,
    [liveThought, parts.steps, thought],
  )
  const attention =
    pending ||
    focused ||
    parts.result?.isError ||
    tools.some((step) => ["failed", "denied"].includes(stateOf(step, context)))
  const folded =
    (live || parts.init !== undefined || parts.steps.length > 0) && (!focusing || attention || live)
  // Folding it away while the agent works would leave a hole where it was being read.
  const said =
    live && !writing && !open && parts.reply.length === 0 ? lastSaid(parts.steps) : undefined
  const error = parts.result?.isError === true ? parts.result : undefined
  const resultId = messages.find((message) => message.content._tag === "result")?.id
  const session = useChatThread()

  return (
    <div className="group/turn flex min-w-0 flex-col gap-3">
      {folded && (
        <Collapsible
          open={open}
          onOpenChange={focusing ? setChosenInFocus : setChosen}
          className="min-w-0"
        >
          <TurnLine
            open={open}
            live={live}
            pending={pending}
            writing={writing}
            thought={thought}
            startedAt={startedAt}
            ms={live ? undefined : workedMs(startedAt, messages, parts.result)}
            steps={parts.steps}
            changes={changes}
            context={context}
          />
          <StepContent className="flex flex-col gap-1 pt-2">
            {!live && parts.init !== undefined && <StartedWith content={parts.init} />}
            <TurnSteps steps={steps} context={context} />
            {thinking && parts.reply.length === 0 && <LiveStep thought={thought} />}
            {!live && parts.reply.length > 0 && (
              <span aria-hidden="true" className="mt-2 h-px bg-border" />
            )}
          </StepContent>
        </Collapsible>
      )}
      {session && latest && <AgentTeam session={session} reply={end?.reply ?? ""} />}
      {session !== null && (
        <TurnMediaStrip
          sessionId={session.id}
          worktreePath={worktreePath}
          steps={parts.steps}
          toolCalls={toolCalls}
          reply={parts.reply}
        />
      )}
      {said !== undefined && <Markdown text={said} size="reading" />}
      {parts.reply.map((part, index) =>
        part._tag === "text" ? (
          <Markdown key={index} text={part.text} size="reading" />
        ) : part._tag === "plan" ? (
          <PlanCard
            key={part.toolUseId}
            toolUseId={part.toolUseId}
            plan={part.plan}
            request={planned.get(part.toolUseId)}
            call={toolCalls[part.toolUseId]}
            live={live}
            latest={part.toolUseId === latestPlan}
            reveal={part.toolUseId === findTool}
          />
        ) : part._tag === "suggestion" ? (
          <SuggestedKeep
            key={part.toolUseId}
            suggestion={part.suggestion}
            call={toolCalls[part.toolUseId]}
          />
        ) : (
          <div key={part.toolUseId} data-find-tool={part.toolUseId} className="contents">
            <VisualCard visual={part.visual} />
          </div>
        ),
      )}
      {thinking && open && parts.reply.length > 0 && <LiveStep thought={thought} />}
      {error !== undefined && (
        <p className="flex min-w-0 items-start gap-2 text-2sm text-destructive">
          <TriangleAlert aria-hidden="true" className="mt-0.75 size-3.5 shrink-0" />
          <span data-find-error className="min-w-0 wrap-break-word whitespace-pre-wrap">
            {error.subtype === "error_during_execution"
              ? "Stopped before finishing."
              : (error.text ?? error.subtype)}
          </span>
        </p>
      )}
      <TurnFooter changes={changes} result={parts.result} resultId={resultId} end={end} />
    </div>
  )
}, sameTurn)

function TurnMediaStrip({
  sessionId,
  worktreePath,
  steps,
  toolCalls,
  reply,
}: {
  readonly sessionId: string
  readonly worktreePath: string
  readonly steps: ReadonlyArray<Step>
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly reply: ReturnType<typeof turnParts>["reply"]
}) {
  const listing = useAtomValue(fileListAtom(sessionId as ChatMessage["sessionId"]))
  const files = AsyncResult.isSuccess(listing) ? listing.value.files : undefined
  const items = useMemo(
    () =>
      turnMediaOf(
        steps,
        toolCalls,
        reply,
        sessionId,
        worktreePath,
        files === undefined ? undefined : indexFiles(files),
      ),
    [files, reply, sessionId, steps, toolCalls, worktreePath],
  )
  if (items.length === 0) return null
  return (
    <div data-image-group="" className="flex flex-wrap items-start gap-2.5">
      {items.map((item) => (
        <LocalChatImage
          key={item.key}
          sessionId={sessionId}
          source={item.source}
          alt={item.label}
          subtitle={item.detail}
          size="strip"
        />
      ))}
    </div>
  )
}
