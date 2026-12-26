import { type ChecksResult, checksMessage, formatDuration } from "@humanity/contracts"
import { cn } from "cn"
import { CircleAlert, CircleCheck, CircleHelp, LoaderCircle, SquareTerminal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { checksLabel, type InsertBlock } from "@/features/chat/blocks"
import { showTerminal } from "@/features/terminal/showTerminal"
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
  return terminalId === null ? (
    <span className={className} title={result.command}>
      {chip}
    </span>
  ) : (
    <button
      type="button"
      className={cn(className, "hover:bg-foreground/12")}
      title={`${result.command}: show its terminal`}
      onClick={() => showTerminal(terminalId)}
    >
      {chip}
    </button>
  )
}

export function ChecksBar({
  sessionId,
  onInsert,
}: {
  readonly sessionId: string
  readonly onInsert?: InsertBlock | undefined
}) {
  useClaim(checksBarClaims)
  const state = useChecksState(sessionId)
  if (state === undefined) return null
  const results = state._tag === "done" ? state.results : undefined
  const tone = results === undefined ? undefined : resultsTone(results)
  const failed = state._tag === "error" || tone === "failed"
  const firstTerminal =
    results === undefined ? null : ((failedResults(results)[0] ?? results[0])?.terminalId ?? null)
  const Icon =
    state._tag === "running" ? LoaderCircle : tone === "passed" ? CircleCheck : CircleAlert
  return (
    <div
      role="status"
      className="flex flex-col gap-1.5 border-b px-4 py-2 text-2sm **:data-[slot=button]:rounded-full"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Icon
          className={cn(
            "size-4 shrink-0",
            state._tag === "running" && "animate-spin text-muted-foreground",
            tone === "passed" && "text-success",
            failed && "text-destructive",
            tone === "unsure" && "text-warning",
          )}
        />
        <span className="min-w-0 flex-1">{checksSummary(state)}</span>
        {firstTerminal !== null && (
          <Button variant="ghost" size="xs" onClick={() => showTerminal(firstTerminal)}>
            <SquareTerminal />
            Terminal
          </Button>
        )}
        {results !== undefined && tone === "failed" && onInsert !== undefined && (
          <Button
            size="xs"
            title="Put the failing output in your message, to edit and send"
            onClick={() => {
              onInsert(checksMessage(results), checksLabel(results))
              setChecksState(sessionId, undefined)
            }}
          >
            Add to my message
          </Button>
        )}
        {state._tag !== "running" && (
          <Button variant="ghost" size="xs" onClick={() => setChecksState(sessionId, undefined)}>
            Dismiss
          </Button>
        )}
      </div>
      {results !== undefined && results.length > 1 && (
        <div className="flex flex-wrap gap-1.5 pl-6">
          {results.map((result) => (
            <ResultChip key={result.suite} result={result} />
          ))}
        </div>
      )}
    </div>
  )
}
