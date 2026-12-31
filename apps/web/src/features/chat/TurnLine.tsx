import { isNoProject, plural, type TurnChanges } from "@humanity/contracts"
import { cn } from "cn"
import { ChevronRight, CircleAlert, CircleCheck } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { Hint } from "@/components/Hint"
import { PixelLoader } from "@/components/brand/PixelLoader"
import { CollapsibleTrigger } from "@/components/ui/collapsible"
import { ChangeCount } from "@/features/diff/FileDiffView"
import { usePaneOwner } from "@/features/layout/pane"
import { requestGitView } from "@/features/session/panel/gitViewRequest"
import { showComment } from "@/features/session/panel/showComment"
import { stringField } from "@/features/tools/inputs"
import { findRenderer, isCurrent, type ToolCallProps } from "@/features/tools/registry"
import { toolRenderers } from "@/features/tools/renderers/index"
import { leftCount } from "@/features/tools/reviewComments"
import { useNow } from "@/lib/elapsed"
import { useChatThread } from "./chatThread.ts"
import { useTranscriptActions } from "./transcriptActions.ts"
import { stateOf, type StepContext } from "./TurnTrace.tsx"
import {
  formatWorked,
  isToolStep,
  type Step,
  thoughtPreview,
  type ToolStep,
  turnOutcome,
} from "./turns.ts"
import { Expand } from "@/components/motion/Expand"
import { Swap } from "@/components/motion/Swap"

const PART =
  "flex min-h-6 min-w-0 items-center gap-1.5 rounded-md transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50"

const propsOf = (tool: ToolStep, context: StepContext): ToolCallProps => ({
  toolName: tool.toolName,
  input: tool.input,
  call: context.toolCalls[tool.toolUseId],
  approval: context.approvals.get(tool.toolUseId),
  worktreePath: context.worktreePath,
  state: stateOf(tool, context),
})

/** A turn in one line: the current step while it runs, then what came of it. */
export function TurnLine({
  open,
  live,
  pending,
  writing,
  thought,
  startedAt,
  ms,
  steps,
  changes,
  context,
}: {
  readonly open: boolean
  readonly live: boolean
  readonly pending: boolean
  readonly writing: boolean
  readonly thought: string | undefined
  readonly startedAt: string
  readonly ms: number | undefined
  readonly steps: ReadonlyArray<Step>
  readonly changes: TurnChanges | undefined
  readonly context: StepContext
}) {
  const [checkShown, setCheckShown] = useState(false)
  const [ran, setRan] = useState(live)
  if (live && !ran) setRan(true)
  const finished = ran && !live && "animate-in duration-200 ease-out fade-in-0 zoom-in-50"
  const outcome = useMemo(
    () =>
      live
        ? undefined
        : turnOutcome(
            steps,
            (tool) => stateOf(tool, context),
            changes,
            (tool) => context.approvals.get(tool.toolUseId),
            (tool) => leftCount(context.toolCalls[tool.toolUseId]?.output?.content),
          ),
    [live, steps, changes, context],
  )
  const check = outcome?.check
  const owner = usePaneOwner()
  const thread = useChatThread()
  const { onShowTurnChanges } = useTranscriptActions()
  const showChanges = () => {
    if (changes === undefined || onShowTurnChanges === undefined) requestGitView(owner, "changes")
    else onShowTurnChanges(changes)
  }
  const failed = steps.some(
    (step) => isToolStep(step) && ["denied", "failed"].includes(stateOf(step, context)),
  )
  if (!open && !live && !pending && (!failed || outcome?.check?.passed === true))
    return (
      <CollapsibleTrigger
        className={cn(
          PART,
          "cursor-pointer text-2sm text-muted-foreground hover:text-foreground",
          ran && "animate-in duration-150 ease-out fade-in-0",
        )}
        aria-label="Show the steps"
      >
        {ms === undefined ? "Show work" : "Worked for " + formatWorked(ms)}
        <ChevronRight className="size-3.5" />
      </CollapsibleTrigger>
    )
  const edited = outcome !== undefined && (
    <>
      Edited
      <span className="font-medium text-foreground">{plural(outcome.files, "file")}</span>
      {outcome.lines !== undefined && <ChangeCount {...outcome.lines} />}
    </>
  )
  return (
    <>
      <div className="flex min-w-0 items-center gap-1.5 text-2sm text-muted-foreground">
        {outcome === undefined ? (
          <span className={PART}>
            <PixelLoader className="mr-0.5 shrink-0 text-foreground" />
            <span className="min-w-0 truncate">
              <Swap text id={open || pending ? "working" : currentStepId(steps, writing, context)}>
                {open || pending ? (
                  "Working"
                ) : (
                  <CurrentStep
                    steps={steps}
                    writing={writing}
                    thought={thought}
                    context={context}
                  />
                )}
              </Swap>
            </span>
          </span>
        ) : (
          <>
            {outcome.files > 0 &&
              (isNoProject(thread?.projectId) ? (
                <span className={cn(PART, "shrink-0")}>{edited}</span>
              ) : (
                <Hint
                  label={changes === undefined ? "Open the changes" : "Show what this turn changed"}
                >
                  <button
                    type="button"
                    className={cn(PART, "shrink-0 cursor-pointer hover:text-foreground")}
                    onClick={showChanges}
                  >
                    {edited}
                  </button>
                </Hint>
              ))}
            {outcome.files > 0 && outcome.comments > 0 && <span aria-hidden="true">·</span>}
            {outcome.comments > 0 && (
              <Hint label="Show them on the changes">
                <button
                  type="button"
                  className={cn(PART, "shrink-0 cursor-pointer hover:text-foreground")}
                  onClick={() => showComment(owner, "first")}
                >
                  Left
                  <span className="font-medium text-foreground">
                    {plural(outcome.comments, "comment")}
                  </span>
                </button>
              </Hint>
            )}
            {(outcome.files > 0 || outcome.comments > 0) && check !== undefined && (
              <span aria-hidden="true">·</span>
            )}
            {check !== undefined && (
              <Hint label="Show its output">
                <button
                  type="button"
                  className={cn(PART, "cursor-pointer hover:text-foreground")}
                  aria-expanded={checkShown}
                  onClick={() => setCheckShown(!checkShown)}
                >
                  {check.passed ? (
                    <CircleCheck
                      aria-hidden="true"
                      className={cn("size-3.5 shrink-0 text-success", finished)}
                    />
                  ) : (
                    <CircleAlert
                      aria-hidden="true"
                      className={cn("size-3.5 shrink-0 text-destructive", finished)}
                    />
                  )}
                  <code className="truncate font-mono text-xs text-foreground">
                    {stringField(check.tool.input, "command")}
                  </code>
                  <span className="shrink-0">{check.passed ? "passed" : "failed"}</span>
                </button>
              </Hint>
            )}
            {outcome.otherwise !== undefined && (
              <span className="truncate">{outcome.otherwise}</span>
            )}
          </>
        )}
        {pending && (
          <span className="shrink-0 text-xs font-medium text-warning">waiting for you</span>
        )}
        <Hint label={open ? "Hide the steps" : "Show the steps"}>
          <CollapsibleTrigger
            className={cn(PART, "group/fold ml-auto shrink-0 cursor-pointer hover:text-foreground")}
            aria-label={open ? "Hide the steps" : "Show the steps"}
          >
            <span className="tabular-nums">
              {live ? <LiveElapsed startedAt={startedAt} /> : ms !== undefined && formatWorked(ms)}
            </span>
            <ChevronRight
              aria-hidden="true"
              className="size-3.5 shrink-0 transition-transform group-aria-expanded/fold:rotate-90"
            />
          </CollapsibleTrigger>
        </Hint>
      </div>
      {check !== undefined && (
        <Expand open={checkShown}>
          <div className="pt-1.5 text-xs">
            <StepDetail {...propsOf(check.tool, context)} />
          </div>
        </Expand>
      )}
    </>
  )
}

function StepDetail(props: ToolCallProps) {
  const { Detail } = findRenderer(toolRenderers, props.toolName, props.input)
  return <Detail {...props} />
}

const currentStepId = (
  steps: ReadonlyArray<Step>,
  writing: boolean,
  context: StepContext,
): string =>
  steps.filter(isToolStep).findLast((each) => isCurrent(stateOf(each, context)))?.toolUseId ??
  (writing ? "writing" : "thinking")

function CurrentStep({
  steps,
  writing,
  thought,
  context,
}: {
  readonly steps: ReadonlyArray<Step>
  readonly writing: boolean
  readonly thought: string | undefined
  readonly context: StepContext
}): ReactNode {
  const tool = steps.filter(isToolStep).findLast((each) => isCurrent(stateOf(each, context)))
  if (tool === undefined) {
    const label = writing ? "Writing" : thought === undefined ? "Thinking" : thoughtPreview(thought)
    return <span className="shimmer motion-reduce:shimmer-none">{label}</span>
  }
  const props = propsOf(tool, context)
  const { Summary } = findRenderer(toolRenderers, props.toolName, props.input)
  return <Summary {...props} />
}

function LiveElapsed({ startedAt }: { readonly startedAt: string }) {
  const ms = useNow(1000) - Date.parse(startedAt)
  return Number.isFinite(ms) ? formatWorked(ms) : null
}
