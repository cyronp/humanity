import type { MessageContent, TurnChanges } from "@humanity/contracts"
import { cn } from "cn"
import { FileDiff, GitFork } from "lucide-react"
import { useState } from "react"
import { Spinner } from "@/components/ui/spinner"
import { CopyButton } from "@/components/CopyButton"
import { IconButton } from "@/components/IconButton"
import { KeepButton } from "@/features/keep/KeepButton"
import { formatTokens } from "@/features/session/usage"
import { type TranscriptActions, type TurnEnd, useTranscriptActions } from "./transcriptActions.ts"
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
      <TurnActions turn={end} resultId={resultId} />
      {result !== undefined && <TurnUsagePill result={result} />}
    </div>
  )
}

function TurnChangesButton({ changes }: { readonly changes: TurnChanges }) {
  const { onShowTurnChanges } = useTranscriptActions()
  if (onShowTurnChanges === undefined) return null
  return (
    <IconButton
      variant="muted"
      size="icon-xs"
      className={REVEAL_TURN}
      label="Show what this turn changed"
      onClick={() => onShowTurnChanges(changes)}
    >
      <FileDiff />
    </IconButton>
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

function TurnActions({
  turn,
  resultId,
}: {
  readonly turn: TurnEnd | undefined
  readonly resultId: string | undefined
}) {
  const { onFork } = useTranscriptActions()
  if (turn === undefined) return null
  return (
    <div className="flex shrink-0 items-center gap-1">
      {turn.reply !== "" && (
        <CopyButton text={turn.reply} label="Copy response" className={REVEAL_TURN} />
      )}
      {onFork !== undefined && <ForkButton turn={turn} onFork={onFork} />}
      {turn.reply !== "" && resultId !== undefined && (
        <KeepButton
          messageId={resultId}
          text={turn.reply}
          from="agent"
          className={cn(REVEAL_TURN, "aria-expanded:opacity-100")}
        />
      )}
    </div>
  )
}

function ForkButton({
  turn,
  onFork,
}: {
  readonly turn: TurnEnd
  readonly onFork: NonNullable<TranscriptActions["onFork"]>
}) {
  const { working = false } = useTranscriptActions()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const fork = async () => {
    if (working || pending) return
    setPending(true)
    setError(undefined)
    setError(await onFork(turn))
    setPending(false)
  }
  return (
    <>
      <IconButton
        variant="muted"
        size="icon-xs"
        className={cn(!pending && REVEAL_TURN, "aria-disabled:text-muted-foreground/50")}
        label="Fork from here"
        tooltip={
          working
            ? "The agent is working. Stop it to fork from here."
            : "Fork from here, into a thread and a worktree of its own"
        }
        aria-disabled={working || pending}
        onClick={() => void fork()}
      >
        {pending ? <Spinner /> : <GitFork />}
      </IconButton>
      {error !== undefined && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </>
  )
}
