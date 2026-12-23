import {
  type Approval,
  type ChatMessage,
  isPendingApproval,
  type ToolCall,
  type TurnChanges,
} from "@humanity/contracts"
import { ChevronRight, TriangleAlert } from "lucide-react"
import { memo, useMemo, useState } from "react"
import { PixelLoader } from "@/components/brand/PixelLoader"
import { Collapsible, CollapsibleTrigger } from "@/components/ui/collapsible"
import { isCurrent } from "@/features/tools/registry"
import { VisualCard } from "@/features/visuals/VisualCard"
import { StepContent } from "@/features/tools/StepRow"
import { useNow } from "@/lib/elapsed"
import { useUiPreferences } from "@/lib/uiPreferences"
import { Markdown } from "./Markdown.tsx"
import type { TurnEnd } from "./transcriptActions.ts"
import { TurnFooter } from "./TurnFooter.tsx"
import { LiveStep, StartedWith, stateOf, type StepContext, TurnSteps } from "./TurnTrace.tsx"
import { formatWorked, isToolStep, type Step, turnParts, workedMs } from "./turns.ts"

export interface AgentTurnProps {
  readonly messages: ReadonlyArray<ChatMessage>
  readonly startedAt: string
  readonly live: boolean
  readonly writing: boolean
  readonly focused: boolean
  readonly end: TurnEnd | undefined
  readonly changes?: TurnChanges | undefined
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly approvals: ReadonlyMap<string, Approval>
  readonly worktreePath: string
}

const sameMessages = (a: ReadonlyArray<ChatMessage>, b: ReadonlyArray<ChatMessage>) =>
  a.length === b.length && a.every((message, index) => message === b[index])

const sameTurn = (a: AgentTurnProps, b: AgentTurnProps) =>
  a.startedAt === b.startedAt &&
  a.live === b.live &&
  a.writing === b.writing &&
  a.focused === b.focused &&
  a.changes === b.changes &&
  a.toolCalls === b.toolCalls &&
  a.approvals === b.approvals &&
  a.worktreePath === b.worktreePath &&
  a.end?.reply === b.end?.reply &&
  a.end?.nextMessage?.id === b.end?.nextMessage?.id &&
  sameMessages(a.messages, b.messages)

const isPending = (approvals: ReadonlyMap<string, Approval>, steps: ReadonlyArray<Step>) =>
  steps.some((step) => {
    if (!isToolStep(step)) return false
    const approval = approvals.get(step.toolUseId)
    return approval !== undefined && isPendingApproval(approval)
  })

export const AgentTurn = memo(function AgentTurn({
  messages,
  startedAt,
  live,
  writing,
  focused,
  end,
  changes,
  toolCalls,
  approvals,
  worktreePath,
}: AgentTurnProps) {
  const [{ expandToolCalls }] = useUiPreferences()
  const parts = useMemo(() => turnParts(messages), [messages])
  const pending = useMemo(
    () =>
      isPending(approvals, parts.steps) ||
      [...parts.subagents.values()].some((steps) => isPending(approvals, steps)),
    [approvals, parts],
  )
  const [chosen, setChosen] = useState<boolean>()
  const open = chosen ?? (live || pending || focused || expandToolCalls)
  const context: StepContext = {
    toolCalls,
    approvals,
    worktreePath,
    subagents: parts.subagents,
    live: live || pending,
  }
  const tools = parts.steps.filter(isToolStep)
  const thinking = live && !writing && !tools.some((tool) => isCurrent(stateOf(tool, context)))
  const last = parts.steps.at(-1)
  const thought = thinking && last?._tag === "thinking" ? last.text : undefined
  const steps = useMemo(
    () => (thought === undefined ? parts.steps : parts.steps.slice(0, -1)),
    [parts.steps, thought],
  )
  const folded = live || parts.init !== undefined || parts.steps.length > 0
  const error = parts.result?.isError === true ? parts.result : undefined
  const resultId = messages.find((message) => message.content._tag === "result")?.id

  return (
    <div className="group/turn flex min-w-0 flex-col gap-3">
      {folded && (
        <Collapsible open={open} onOpenChange={setChosen} className="min-w-0">
          <div className="flex min-w-0 items-center gap-3">
            <CollapsibleTrigger className="group/fold flex min-h-6 min-w-0 cursor-pointer items-center gap-1.5 rounded-md text-left text-2sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
              {live && !open && <PixelLoader className="mr-0.5 text-foreground" />}
              <TurnTitle
                live={live}
                startedAt={startedAt}
                ms={live ? undefined : workedMs(startedAt, messages, parts.result)}
                tools={tools.length}
              />
              {pending && !open && (
                <span className="shrink-0 text-xs font-medium text-warning">waiting for you</span>
              )}
              <ChevronRight
                aria-hidden="true"
                className="size-3.5 shrink-0 transition-transform group-aria-expanded/fold:rotate-90"
              />
            </CollapsibleTrigger>
            <span aria-hidden="true" className="h-px min-w-4 flex-1 bg-border" />
          </div>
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
      {parts.reply.map((part, index) =>
        part._tag === "text" ? (
          <Markdown key={index} text={part.text} size="reading" />
        ) : (
          <VisualCard key={part.toolUseId} visual={part.visual} />
        ),
      )}
      {thinking && open && parts.reply.length > 0 && <LiveStep thought={thought} />}
      {error !== undefined && (
        <p className="flex min-w-0 items-start gap-2 text-sm text-destructive">
          <TriangleAlert aria-hidden="true" className="mt-0.75 size-3.5 shrink-0" />
          <span className="min-w-0 wrap-break-word whitespace-pre-wrap">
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

function TurnTitle({
  live,
  startedAt,
  ms,
  tools,
}: {
  readonly live: boolean
  readonly startedAt: string
  readonly ms: number | undefined
  readonly tools: number
}) {
  const calls = `${tools} tool call${tools === 1 ? "" : "s"}`
  if (!live && ms !== undefined && ms < 1000 && tools > 0) return <span>{calls}</span>
  return (
    <>
      <span className="shrink-0 tabular-nums">
        {live ? (
          <LiveElapsed startedAt={startedAt} />
        ) : ms === undefined ? (
          "Steps"
        ) : (
          `Worked for ${formatWorked(ms)}`
        )}
      </span>
      {tools > 0 && <span className="truncate text-muted-foreground">· {calls}</span>}
    </>
  )
}

function LiveElapsed({ startedAt }: { readonly startedAt: string }) {
  const now = useNow(1000)
  const ms = now - Date.parse(startedAt)
  return Number.isFinite(ms) ? `Working for ${formatWorked(ms)}` : "Working"
}
