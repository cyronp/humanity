import {
  type ChecksResult,
  checksMessage,
  formatDuration,
  type SessionId,
} from "@humanity/contracts"
import { cn } from "cn"
import { ChevronRight, CircleAlert, CircleCheck, CircleHelp, X } from "lucide-react"
import { useState } from "react"
import { Hint } from "@/components/Hint"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleTrigger } from "@/components/ui/collapsible"
import { bugReportPanel } from "@/features/bug-report/request"
import { checksReport } from "@/features/bug-report/excerpts"
import { checksLabel, type InsertBlock } from "@/features/chat/blocks"
import { NowAction } from "@/features/chat/NowLine"
import { StepContent } from "@/features/tools/StepRow"
import { showTerminal } from "@/features/terminal/showTerminal"
import { usePaneOwner } from "@/features/layout/pane"
import { useClaim } from "@/lib/claims"
import { CheckIcon, CheckResults } from "./CheckReport.tsx"
import { checksBarClaims, checksSummary, setChecksState, useChecksState } from "./checks.ts"
import { ofResults } from "./turnResult.ts"

export function ResultChip({ result }: { readonly result: ChecksResult }) {
  const owner = usePaneOwner()
  const Icon =
    result.outcome === "passed"
      ? CircleCheck
      : result.outcome === "failed"
        ? CircleAlert
        : CircleHelp
  const chip = (
    <>
      <Icon
        className={cn(
          "size-3.5 shrink-0",
          result.outcome === "passed" && "text-success",
          result.outcome === "failed" && "text-destructive",
          (result.outcome === "timeout" || result.outcome === "untracked") && "text-warning",
        )}
      />
      <span className="font-mono">{result.suite}</span>
      {result.durationMs !== null && (
        <span className="text-muted-foreground tabular-nums">
          {formatDuration(result.durationMs)}
        </span>
      )}
    </>
  )
  const className =
    "inline-flex items-center gap-1.5 rounded-full bg-foreground/7 px-2 py-0.5 text-xs"
  const { terminalId } = result
  return terminalId === null || owner === undefined ? (
    <span className={className} title={result.command}>
      {chip}
    </span>
  ) : (
    <Hint label={`${result.command}: show its terminal`}>
      <button
        type="button"
        className={cn(className, "hover:bg-foreground/12")}
        onClick={() => showTerminal(owner, terminalId)}
      >
        {chip}
      </button>
    </Hint>
  )
}

export function ChecksBar({
  sessionId,
  onInsert,
  className,
}: {
  readonly sessionId: SessionId
  readonly onInsert?: InsertBlock | undefined
  readonly className?: string
}) {
  useClaim(checksBarClaims(sessionId))
  const state = useChecksState(sessionId)
  const [open, setOpen] = useState(false)
  if (state === undefined) return null
  const results = state._tag === "done" ? state.results : undefined
  const check = results === undefined ? undefined : ofResults(results)
  const tone = state._tag === "running" ? "running" : (check?.tone ?? "failed")
  const line = (
    <>
      <span className="flex size-4 shrink-0 items-center justify-center">
        <CheckIcon tone={tone} />
      </span>
      {check === undefined ? (
        <span className="min-w-0 wrap-anywhere">{checksSummary(state)}</span>
      ) : (
        <span className="min-w-0 truncate">
          {check.name !== undefined && (
            <>
              <span className="font-mono text-xs">{check.name}</span>{" "}
            </>
          )}
          {check.text}
        </span>
      )}
    </>
  )
  const dismiss = () => setChecksState(sessionId, undefined)
  return (
    <Collapsible
      open={open && results !== undefined}
      onOpenChange={setOpen}
      className={cn("shrink-0 text-2sm", className)}
    >
      <div role="status" className="flex min-h-9 items-center gap-2 pr-2 pl-3.5">
        {results === undefined ? (
          <div className="flex min-w-0 items-center gap-2 py-1.5">{line}</div>
        ) : (
          <CollapsibleTrigger className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            {line}
          </CollapsibleTrigger>
        )}
        {results !== undefined && tone === "failed" && onInsert !== undefined && (
          <NowAction
            title="Adds the output to your message"
            onClick={() => {
              onInsert(checksMessage(results), checksLabel(results))
              dismiss()
            }}
          >
            Fix it
          </NowAction>
        )}
        {state._tag === "error" && (
          <IconButton
            variant="muted"
            size="icon-xs"
            label="Dismiss"
            className="ml-auto"
            onClick={dismiss}
          >
            <X />
          </IconButton>
        )}
        {results !== undefined && (
          <Hint label={open ? "Show less" : "Show more"}>
            <CollapsibleTrigger
              aria-label={open ? "Show less" : "Show more"}
              className="group/more ml-auto flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <ChevronRight
                aria-hidden="true"
                className="size-3.5 transition-transform group-aria-expanded/more:rotate-90"
              />
            </CollapsibleTrigger>
          </Hint>
        )}
      </div>
      {results !== undefined && (
        <StepContent>
          <div className="text-xs">
            {results.length === 1 && tone === "unsure" && (
              <p className="px-3.5 pb-1 text-muted-foreground">{checksSummary(state)}</p>
            )}
            <CheckResults sessionId={sessionId} results={results} />
            <div className="flex items-center gap-1 px-2 pb-2">
              {tone === "failed" && (
                <Button
                  variant="muted"
                  size="xs"
                  onClick={() => bugReportPanel.show({ sessionId, from: checksReport(results) })}
                >
                  Report a bug
                </Button>
              )}
              <Button variant="muted" size="xs" onClick={dismiss}>
                Dismiss
              </Button>
            </div>
          </div>
        </StepContent>
      )}
    </Collapsible>
  )
}
