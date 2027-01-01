import { type MergeCheck, type MergeStep, plural } from "@humanity/contracts"
import { cn } from "cn"
import { CircleAlert, CircleCheck, CircleDashed } from "lucide-react"
import { Button } from "@/components/ui/button"
import { conflictOf, filesLeftOut } from "./mergeCheck.ts"

const STEP = {
  merged: { Icon: CircleCheck, tone: "text-success", label: "Merged" },
  conflict: { Icon: CircleAlert, tone: "text-destructive", label: "Conflict" },
  skipped: { Icon: CircleDashed, tone: "text-muted-foreground", label: "Not reached" },
} as const

function StepIcon({ outcome }: { readonly outcome: MergeStep["outcome"] }) {
  const { Icon, tone } = STEP[outcome]
  return <Icon aria-hidden className={cn("size-3.5 shrink-0", tone)} />
}

/** What happened to each branch. */
export function MergeResult({
  check,
  pending,
  onRerun,
  onAskAgent,
}: {
  readonly check: MergeCheck
  readonly pending: boolean
  readonly onRerun: (reversed: boolean) => void
  readonly onAskAgent: () => void
}) {
  const conflicts = conflictOf(check) !== undefined
  const leftOut = filesLeftOut(check)
  return (
    <div className="flex items-start gap-2 px-3.5 py-2.5 text-2sm">
      <span className="flex h-5 items-center">
        <StepIcon outcome={conflicts ? "conflict" : "merged"} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col">
          <h3 className="font-medium">
            {conflicts ? "They conflict" : "They merge without conflicts"}
          </h3>
          <p className="font-mono text-xs wrap-anywhere text-muted-foreground">
            {check.steps.map(({ branch }) => branch).join(" + ")} into {check.targetBranch}
          </p>
        </div>
        {leftOut.length > 0 && (
          <p className="text-muted-foreground" title={leftOut.join("\n")}>
            {plural(leftOut.length, "file")} not committed, so left out.
          </p>
        )}
        <ol className="flex flex-col gap-1">
          {check.steps.map((step) => (
            <Step key={step.branch} step={step} />
          ))}
        </ol>
        <div className="-ml-2 flex flex-wrap items-center gap-1">
          {conflicts && (
            <Button size="xs" variant="outline" onClick={onAskAgent}>
              Ask an agent to fix it
            </Button>
          )}
          {conflicts && check.steps.length > 1 && (
            <Button size="xs" variant="muted" disabled={pending} onClick={() => onRerun(true)}>
              Try the other order
            </Button>
          )}
          <Button size="xs" variant="muted" disabled={pending} onClick={() => onRerun(false)}>
            Try again
          </Button>
        </div>
      </div>
    </div>
  )
}

function Step({ step }: { readonly step: MergeStep }) {
  return (
    <li className="flex min-w-0 flex-col">
      <span className="flex min-w-0 items-center gap-1.5">
        <StepIcon outcome={step.outcome} />
        <span className="min-w-0 truncate font-mono text-xs">{step.branch}</span>
        <span className="ml-auto shrink-0 text-xs text-muted-foreground">
          {STEP[step.outcome].label}
        </span>
      </span>
      {step.conflictingFiles.map((file) => (
        <span key={file} className="pl-5 font-mono text-xs wrap-anywhere text-destructive">
          {file}
        </span>
      ))}
      {step.detail !== null && (
        <span className="pl-5 text-xs wrap-anywhere text-destructive">{step.detail}</span>
      )}
    </li>
  )
}
