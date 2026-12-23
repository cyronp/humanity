import type { Approval, MessageContent, ToolCall } from "@humanity/contracts"
import { Brain, Info, Pencil, Plug, Search, Terminal, Wrench } from "lucide-react"
import { type ReactNode, useMemo } from "react"
import { ChangeCount } from "@/features/diff/FileDiffView"
import { editTotals } from "@/features/tools/edits"
import { isCurrent, type StepState, stepStateOf } from "@/features/tools/registry"
import { DetailSection, Line } from "@/features/tools/renderers/common"
import { StepRow } from "@/features/tools/StepRow"
import { ToolCallCard } from "@/features/tools/ToolCallCard"
import { useUiPreferences } from "@/lib/uiPreferences"
import { Markdown } from "./Markdown.tsx"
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

export interface StepContext {
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly approvals: ReadonlyMap<string, Approval>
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
  const phases = useMemo(() => phasesOf(steps), [steps])
  return phases.map((phase, index) => <PhaseSteps key={index} phase={phase} context={context} />)
}

function PhaseSteps({ phase, context }: { readonly phase: Phase; readonly context: StepContext }) {
  const settled = phase.steps.filter((step) => !isNow(step, context))
  const folds = settled.filter(isToolStep).length > 1
  return (
    <>
      {folds && <StepGroup phase={{ ...phase, steps: settled }} context={context} />}
      <Steps
        steps={folds ? phase.steps.filter((step) => isNow(step, context)) : phase.steps}
        context={context}
      />
    </>
  )
}

function Steps({
  steps,
  context,
}: {
  readonly steps: ReadonlyArray<Step>
  readonly context: StepContext
}) {
  return steps.map((step, index) => {
    switch (step._tag) {
      case "text":
        return (
          <div key={index} className="py-1.5">
            <Markdown text={step.text} size="reading" />
          </div>
        )
      case "thinking":
        return <Thought key={index} text={step.text} />
      case "tool": {
        const nested = context.subagents.get(step.toolUseId)
        return (
          <ToolCallCard
            key={step.toolUseId}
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
        )
      }
    }
  })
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
      startOpen={expandToolCalls}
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
  return <StepRow running label={thought === undefined ? "Thinking" : thoughtPreview(thought)} />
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
