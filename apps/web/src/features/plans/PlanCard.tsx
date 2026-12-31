import {
  type PendingConfirmation,
  planText,
  type ProposedPlan,
  type ToolCall,
} from "@humanity/contracts"
import { cn } from "cn"
import { ChevronRight } from "lucide-react"
import { memo, useState } from "react"
import { CopyButton } from "@/components/CopyButton"
import { Collapsible, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Markdown } from "@/features/chat/Markdown"
import { StepContent } from "@/features/tools/StepRow"
import { PLAN_STATE_TEXT, planState } from "./plans.ts"

export const PlanCard = memo(function PlanCard({
  toolUseId,
  plan,
  request,
  call,
  live,
  latest,
  reveal,
}: {
  readonly toolUseId: string
  readonly plan: ProposedPlan
  readonly request: PendingConfirmation | undefined
  readonly call: ToolCall | undefined
  readonly live: boolean
  readonly latest: boolean
  readonly reveal?: boolean
}) {
  const [chosen, setChosen] = useState<boolean>()
  const state = planState(request, call, live)
  const open =
    reveal ||
    (chosen ?? (state === "waiting" || (latest && (state === "kept" || state === "undecided"))))
  const answer = PLAN_STATE_TEXT[state]
  return (
    <Collapsible open={open} onOpenChange={setChosen} asChild>
      <section
        aria-label={`Plan: ${plan.title}`}
        data-plan={toolUseId}
        className="min-w-0 border smooth-16"
      >
        <div className="flex min-w-0 items-start gap-2 py-2.5 pr-2.5 pl-4">
          <CollapsibleTrigger className="group/plan flex min-w-0 flex-1 cursor-pointer items-start gap-1.5 rounded-md text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            <span
              className={cn(
                "min-w-0 font-medium",
                open ? "text-lg leading-6 text-balance" : "truncate text-sm leading-6",
              )}
            >
              {plan.title}
            </span>
            <span className="flex h-6 shrink-0 items-center text-muted-foreground">
              <ChevronRight
                aria-hidden="true"
                className="size-3.5 transition-transform group-aria-expanded/plan:rotate-90"
              />
            </span>
          </CollapsibleTrigger>
          {answer !== undefined && (
            <span className="shrink-0 text-xs leading-6 text-muted-foreground">{answer}</span>
          )}
          <CopyButton text={planText(plan)} label="Copy the plan" />
        </div>
        {request?.comment !== undefined && (
          <p className="-mt-1 px-4 pb-3 text-2sm wrap-anywhere whitespace-pre-wrap text-muted-foreground">
            <span className="font-medium text-foreground">You:</span> {request.comment}
          </p>
        )}
        <StepContent className="px-4 pb-4">
          <Markdown text={plan.body} size="plan" />
        </StepContent>
      </section>
    </Collapsible>
  )
})
