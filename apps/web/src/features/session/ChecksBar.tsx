import {
  type ChecksResult,
  checksMessage,
  formatDuration,
  type SessionId,
} from "@humanity/contracts"
import { cn } from "cn"
import {
  Bug,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  LoaderCircle,
  SquareTerminal,
  X,
} from "lucide-react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { bugReportDialog } from "@/features/bug-report/BugReportDialog"
import { checksReport } from "@/features/bug-report/excerpts"
import { checksLabel, type InsertBlock } from "@/features/chat/blocks"
import { showTerminal } from "@/features/terminal/showTerminal"
import { usePaneOwner } from "@/features/layout/pane"
import { useClaim } from "@/lib/claims"
import {
  checksBarClaims,
  checksSummary,
  failedResults,
  resultsTone,
  setChecksState,
  useChecksState,
} from "./checks.ts"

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
    <button
      type="button"
      className={cn(className, "hover:bg-foreground/12")}
      title={`${result.command}: show its terminal`}
      onClick={() => showTerminal(owner, terminalId)}
    >
      {chip}
    </button>
  )
}

export function ChecksBar({
  sessionId,
  onInsert,
}: {
  readonly sessionId: SessionId
  readonly onInsert?: InsertBlock | undefined
}) {
  useClaim(checksBarClaims(sessionId))
  const state = useChecksState(sessionId)
  if (state === undefined) return null
  const results = state._tag === "done" ? state.results : undefined
  const tone = results === undefined ? undefined : resultsTone(results)
  const failed = state._tag === "error" || tone === "failed"
  const firstTerminal =
    results === undefined ? null : ((failedResults(results)[0] ?? results[0])?.terminalId ?? null)
  const fixable = tone === "failed" && onInsert !== undefined
  const Icon =
    state._tag === "running" ? LoaderCircle : tone === "passed" ? CircleCheck : CircleAlert
  return (
    <div
      role="status"
      className="flex flex-col gap-2 border-b border-border/60 py-2.5 pr-2 pl-3.5 text-2sm **:data-[slot=button]:rounded-full"
    >
      <div className="flex min-h-6 items-start gap-2">
        <Icon
          className={cn(
            "mt-1 size-4 shrink-0",
            state._tag === "running" && "animate-spin text-muted-foreground",
            tone === "passed" && "text-success",
            failed && "text-destructive",
            tone === "unsure" && "text-warning",
          )}
        />
        <span className="min-w-0 flex-1 py-0.5 font-medium">{checksSummary(state)}</span>
        {state._tag !== "running" && (
          <IconButton
            variant="muted"
            size="icon-xs"
            label="Dismiss"
            onClick={() => setChecksState(sessionId, undefined)}
          >
            <X />
          </IconButton>
        )}
      </div>
      {results !== undefined && results.length > 1 && (
        <div className="flex flex-wrap gap-1.5 pl-6">
          {results.map((result) => (
            <ResultChip key={result.suite} result={result} />
          ))}
        </div>
      )}
      {(firstTerminal !== null || tone === "failed") && (
        <div className="flex flex-wrap items-center gap-1 pl-6">
          {results !== undefined && fixable && (
            <Button
              size="xs"
              title="Put the failing output in your message, to edit and send"
              onClick={() => {
                onInsert?.(checksMessage(results), checksLabel(results))
                setChecksState(sessionId, undefined)
              }}
            >
              Add to my message
            </Button>
          )}
          {results !== undefined && tone === "failed" && (
            <Button
              variant="muted"
              size="xs"
              onClick={() => bugReportDialog.show({ sessionId, from: checksReport(results) })}
            >
              <Bug />
              Report a bug
            </Button>
          )}
          {firstTerminal !== null && (
            <Button
              variant="muted"
              size="xs"
              className={cn(!fixable && "-ml-2")}
              onClick={() => showTerminal(sessionId, firstTerminal)}
            >
              <SquareTerminal />
              Terminal
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
