import { type MessageContent, plural, type TurnChanges } from "@humanity/contracts"
import { cn } from "cn"
import { FileDiff, GitFork } from "lucide-react"
import { CopyButton } from "@/components/CopyButton"
import { IconButton } from "@/components/IconButton"
import { ChangeCount } from "@/features/diff/FileDiffView"
import { formatTokens } from "@/features/session/usage"
import { type TurnEnd, useTranscriptActions } from "./transcriptActions.ts"
import { TurnPageButton } from "./TurnPageButton.tsx"

type TurnResult = Extract<MessageContent, { _tag: "result" }>

const REVEAL_TURN =
  "opacity-0 transition-opacity group-focus-within/turn:opacity-100 group-hover/turn:opacity-100 pointer-coarse:opacity-100"

export function TurnFooter({
  changes,
  result,
  resultId,
  end,
}: {
  readonly changes: TurnChanges | undefined
  readonly result: TurnResult | undefined
  readonly resultId: string | undefined
  readonly end: TurnEnd | undefined
}) {
  if (changes === undefined && result === undefined && end === undefined) return null
  return (
    <div className="-ml-1.5 flex min-h-6 min-w-0 flex-wrap items-center gap-1">
      {changes !== undefined && <TurnChangesButton changes={changes} />}
      <TurnPageButton resultId={resultId} />
      <TurnActions turn={end} />
      {result !== undefined && <TurnUsagePill result={result} />}
    </div>
  )
}

function TurnChangesButton({ changes }: { readonly changes: TurnChanges }) {
  const { onShowTurnChanges } = useTranscriptActions()
  return (
    <button
      type="button"
      className="flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none"
      disabled={onShowTurnChanges === undefined}
      onClick={() => onShowTurnChanges?.(changes)}
      title="Show what this turn changed"
    >
      <FileDiff className="size-3.5" />
      {plural(changes.files, "file")}
      <ChangeCount added={changes.additions} removed={changes.deletions} />
    </button>
  )
}

function TurnUsagePill({ result }: { readonly result: TurnResult }) {
  const { usage, costUsd } = result
  const total =
    usage.inputTokens + usage.outputTokens + usage.cacheReadTokens + usage.cacheCreationTokens
  if (total === 0) return null
  const breakdown = [
    `${usage.inputTokens.toLocaleString()} input`,
    `${usage.cacheReadTokens.toLocaleString()} read from cache`,
    `${usage.cacheCreationTokens.toLocaleString()} written to cache`,
    `${usage.outputTokens.toLocaleString()} output`,
  ].join(", ")
  return (
    <span
      className={cn(
        "flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground tabular-nums",
        REVEAL_TURN,
      )}
      title={`This turn: ${breakdown} tokens${costUsd > 0 ? `, $${costUsd.toFixed(4)}` : ""}`}
    >
      {formatTokens(total)} tokens
      {costUsd > 0 && <span>· {formatCost(costUsd)}</span>}
    </span>
  )
}

const formatCost = (usd: number) => (usd < 0.01 ? "<$0.01" : `$${usd.toFixed(2)}`)

function TurnActions({ turn }: { readonly turn: TurnEnd | undefined }) {
  const { onFork } = useTranscriptActions()
  if (turn === undefined) return null
  return (
    <div className="flex shrink-0 items-center gap-1">
      {turn.reply !== "" && (
        <CopyButton text={turn.reply} label="Copy response" className={REVEAL_TURN} />
      )}
      {onFork !== undefined && (
        <IconButton
          variant="muted"
          size="icon-xs"
          className={REVEAL_TURN}
          label="Fork from here"
          onClick={() => onFork(turn)}
        >
          <GitFork />
        </IconButton>
      )}
    </div>
  )
}
