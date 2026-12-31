import {
  type TranscriptApproval,
  isTodoTool,
  type MessageContent,
  type TodoList,
  type ToolCall,
} from "@humanity/contracts"
import { cn } from "cn"
import { Brain, Info, ListTodo, Pencil, Plug, Search, Terminal, Wrench } from "lucide-react"
import { type ReactNode, useMemo } from "react"
import { ChangeCount } from "@/features/diff/FileDiffView"
import { editTotals } from "@/features/tools/edits"
import { isCurrent, type StepState, stepStateOf } from "@/features/tools/registry"
import { DetailSection, Line } from "@/features/tools/renderers/common"
import { StepRow } from "@/features/tools/StepRow"
import { ToolCallCard } from "@/features/tools/ToolCallCard"
import { useUiPreferences } from "@/lib/uiPreferences"
import { Checklist } from "./Checklist.tsx"
import { Markdown } from "./Markdown.tsx"
import { planLine, planOfSteps, withOnePlanStep } from "./plan.ts"
import {
  isToolStep,
  type Phase,
  type PhaseKind,
  phasesOf,
  phaseSummary,
  type Step,
  thoughtPreview,
  type ToolStep,
} from "./turns.ts"

const ARRIVES = "*:animate-in *:duration-150 *:ease-out *:fade-in-0 *:slide-in-from-bottom-1"

export interface StepContext {
  readonly findTool?: string | undefined
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly approvals: ReadonlyMap<string, TranscriptApproval>
  readonly worktreePath: string
  readonly subagents: ReadonlyMap<string, ReadonlyArray<Step>>
  readonly live: boolean
}

export const stateOf = (tool: ToolStep, context: StepContext): StepState =>
  stepStateOf(
    context.toolCalls[tool.toolUseId],
    context.approvals.get(tool.toolUseId),
    context.live,
  )

const isNow = (step: Step, context: StepContext) =>
  isToolStep(step) && isCurrent(stateOf(step, context))

export function TurnSteps({
  steps,
  context,
}: {
  readonly steps: ReadonlyArray<Step>
  readonly context: StepContext
}) {
  const phases = useMemo(() => phasesOf(withOnePlanStep(steps)), [steps])
  const plan = useMemo(() => planOfSteps(steps, context.toolCalls), [steps, context.toolCalls])
  return phases.map((phase, index) => (
    <PhaseSteps key={index} phase={phase} context={context} plan={plan} />
  ))
}

function PhaseSteps({
  phase,
  context,
  plan,
}: {
  readonly phase: Phase
  readonly context: StepContext
  readonly plan: TodoList | undefined
}) {
  const settled = phase.steps.filter((step) => !isNow(step, context))
  const folds = settled.filter(isToolStep).length > 1
  return (
    <>
      {folds && <StepGroup phase={{ ...phase, steps: settled }} context={context} />}
      <Steps
        steps={folds ? phase.steps.filter((step) => isNow(step, context)) : phase.steps}
        context={context}
        plan={plan}
      />
    </>
  )
}

function Steps({
  steps,
  context,
  plan,
}: {
  readonly steps: ReadonlyArray<Step>
  readonly context: StepContext
  readonly plan?: TodoList | undefined
}) {
  return steps.map((step, index) => {
    switch (step._tag) {
      case "text":
        return (
          <div
            key={index}
            data-find-step
            className={cn("py-1.5", context.live && "animate-in duration-150 ease-out fade-in-0")}
          >
            <Markdown text={step.text} size="reading" />
          </div>
        )
      case "thinking":
        return <Thought key={index} text={step.text} />
      case "tool": {
        if (plan !== undefined && isTodoTool(step.toolName)) {
          return <PlanStep key={step.toolUseId} plan={plan} live={context.live} />
        }
        const nested = context.subagents.get(step.toolUseId)
        return (
          <div
            key={step.toolUseId}
            data-find-tool={step.toolUseId}
            className={cn("contents", context.live && ARRIVES)}
          >
            <ToolCallCard
              toolName={step.toolName}
              input={step.input}
              call={context.toolCalls[step.toolUseId]}
              approval={context.approvals.get(step.toolUseId)}
              worktreePath={context.worktreePath}
              live={context.live}
              {...(nested === undefined || nested.length === 0
                ? {}
                : { nested: <TurnSteps steps={nested} context={context} /> })}
            />
          </div>
        )
      }
    }
  })
}

function PlanStep({ plan, live }: { readonly plan: TodoList; readonly live: boolean }) {
  return (
    <StepRow
      icon={<ListTodo />}
      startOpen
      label={
        <Line verb="Plan">
          <span className="truncate">{planLine(plan.items, live)}</span>
        </Line>
      }
    >
      <Checklist items={plan.items} className="text-2sm" />
    </StepRow>
  )
}

const GROUP_ICON: Record<PhaseKind, ReactNode> = {
  explore: <Search />,
  edit: <Pencil />,
  run: <Terminal />,
  integration: <Plug />,
  other: <Wrench />,
  notes: <Brain />,
}

function StepGroup({ phase, context }: { readonly phase: Phase; readonly context: StepContext }) {
  const [{ expandToolCalls }] = useUiPreferences()
  const tools = phase.steps.filter(isToolStep)
  const states = tools.map((tool) => stateOf(tool, context))
  const failed = states.filter((state) => state === "failed").length
  const denied = states.filter((state) => state === "denied").length
  const { verb, object } = phaseSummary(phase)
  return (
    <StepRow
      icon={GROUP_ICON[phase.kind]}
      failed={failed > 0}
      startOpen={expandToolCalls || tools.some((tool) => tool.toolUseId === context.findTool)}
      label={
        <Line verb={verb}>
          <span className="truncate">{object}</span>
          {phase.kind === "edit" && <EditedLines tools={tools} context={context} />}
        </Line>
      }
      after={
        <>
          {failed > 0 && <span className="shrink-0 text-xs text-destructive">{failed} failed</span>}
          {denied > 0 && <span className="shrink-0 text-xs text-destructive">{denied} denied</span>}
        </>
      }
    >
      <div className="flex min-w-0 flex-col gap-1">
        <Steps steps={phase.steps} context={context} />
      </div>
    </StepRow>
  )
}

function EditedLines({
  tools,
  context,
}: {
  readonly tools: ReadonlyArray<ToolStep>
  readonly context: StepContext
}) {
  const totals = editTotals(
    tools
      .filter((tool) => stateOf(tool, context) === "succeeded")
      .map((tool) => ({ ...tool, approval: context.approvals.get(tool.toolUseId) })),
  )
  return totals === undefined ? null : <ChangeCount {...totals} />
}

function Thought({ text }: { readonly text: string }) {
  const [{ expandThinking }] = useUiPreferences()
  return (
    <StepRow icon={<Brain />} label={thoughtPreview(text)} startOpen={expandThinking}>
      <p className="text-2sm whitespace-pre-wrap text-muted-foreground">{text}</p>
    </StepRow>
  )
}

export function LiveStep({ thought }: { readonly thought?: string | undefined }) {
  const [{ expandThinking }] = useUiPreferences()
  if (thought === undefined) return <StepRow running label="Thinking" />
  return (
    <StepRow running label={thoughtPreview(thought)} startOpen={expandThinking}>
      <p className="text-2sm whitespace-pre-wrap text-muted-foreground">{thought}</p>
    </StepRow>
  )
}

export function StartedWith({
  content,
}: {
  readonly content: Extract<MessageContent, { _tag: "system_init" }>
}) {
  const { model, tools, skills, mcpServers } = content
  const lists = [
    { label: "Skills", names: skills },
    {
      label: "MCP servers",
      names: mcpServers.map((server) => `${server.name} (${server.status})`),
    },
    { label: "Tools", names: tools },
  ].filter((list) => list.names.length > 0)
  return (
    <StepRow
      icon={<Info />}
      label={
        <Line verb="Started with">
          <span className="truncate">{model}</span>
        </Line>
      }
    >
      <div className="flex flex-col gap-2 text-xs">
        {lists.map((list) => (
          <DetailSection key={list.label} label={list.label}>
            <p>{list.names.join(", ")}</p>
          </DetailSection>
        ))}
      </div>
    </StepRow>
  )
}
