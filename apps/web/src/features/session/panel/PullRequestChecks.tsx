import {
  type CheckStatus,
  type Forge,
  type PullRequestCheck,
  type SessionId,
  checkLogMessage,
  plural,
} from "@humanity/contracts"
import { cn } from "cn"
import { useState } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useAction } from "@/lib/useAction"
import { Exit } from "effect"
import { checkLogAtom } from "../atoms.ts"
import {
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleSlash,
  CircleX,
  LoaderCircle,
} from "lucide-react"
import type { InsertBlock } from "@/features/chat/blocks"
import { ForgeLink } from "./ForgeLink.tsx"
import { checksPhrase } from "./publication.ts"
import { Swap } from "@/components/motion/Swap"

export const CHECK_ICON: Record<
  CheckStatus,
  { readonly Icon: typeof CircleCheck; readonly className: string; readonly label: string }
> = {
  success: { Icon: CircleCheck, className: "text-success", label: "Passed" },
  failure: { Icon: CircleX, className: "text-destructive", label: "Failed" },
  running: { Icon: LoaderCircle, className: "animate-spin text-foreground", label: "Running" },
  queued: { Icon: CircleDashed, className: "text-muted-foreground", label: "Queued" },
  cancelled: { Icon: CircleSlash, className: "text-muted-foreground", label: "Cancelled" },
  skipped: { Icon: CircleMinus, className: "text-muted-foreground", label: "Skipped" },
  neutral: { Icon: CircleMinus, className: "text-muted-foreground", label: "Neutral" },
}

export function PullRequestChecks({
  checks,
  forge,
  sessionId,
  onInsert,
}: {
  readonly checks: ReadonlyArray<PullRequestCheck>
  readonly forge: Forge | null
  readonly sessionId: SessionId
  readonly onInsert: InsertBlock | undefined
}) {
  return (
    <section className="flex flex-col" aria-label="Checks">
      <h3 className="flex min-h-6 items-center gap-2 text-xs font-medium text-muted-foreground">
        Checks <span className="font-normal">{checksPhrase(checks)}</span>
      </h3>
      <ul className="flex flex-col">
        {checks.map((check, index) => (
          <CheckRow
            key={`${check.name}-${index}`}
            check={check}
            forge={forge}
            sessionId={sessionId}
            onInsert={onInsert}
          />
        ))}
      </ul>
    </section>
  )
}

function CheckRow({
  check,
  forge,
  sessionId,
  onInsert,
}: {
  readonly check: PullRequestCheck
  readonly forge: Forge | null
  readonly sessionId: SessionId
  readonly onInsert: InsertBlock | undefined
}) {
  const { Icon, className, label } = CHECK_ICON[check.status]
  const took = duration(check.startedAt, check.finishedAt)
  const detail = [
    check.status === "success" && took !== null
      ? took
      : took === null
        ? label
        : `${label} after ${took}`,
    check.description,
  ]
    .filter((part) => part !== null && part !== "")
    .join(" · ")
  return (
    <li className="group/step flex min-h-8 flex-wrap items-center gap-x-2.5">
      <Swap id={check.status}>
        <Icon className={cn("size-3.5 shrink-0", className)} aria-label={label} />
      </Swap>
      <span className="min-w-0 flex-1 truncate text-2sm" title={`${check.name}: ${detail}`}>
        {check.name} <span className="pl-1 text-xs text-muted-foreground">{detail}</span>
      </span>
      {check.status === "failure" && onInsert !== undefined && (
        <AddLogButton sessionId={sessionId} name={check.name} onInsert={onInsert} />
      )}
      {check.url !== null && (
        <ForgeLink
          url={check.url}
          forge={forge}
          label={`Open ${check.name}`}
          className="-mr-1 opacity-70 group-hover/step:opacity-100"
        />
      )}
    </li>
  )
}

function AddLogButton({
  sessionId,
  name,
  onInsert,
}: {
  readonly sessionId: SessionId
  readonly name: string
  readonly onInsert: InsertBlock
}) {
  const { run, pending, error } = useAction(checkLogAtom)
  const [added, setAdded] = useState(false)
  const add = async () => {
    const exit = await run({ payload: { sessionId, name } })
    if (Exit.isFailure(exit)) return
    onInsert(checkLogMessage(exit.value), {
      kind: "log",
      title: "Check log",
      detail: `${name}, ${plural(exit.value.lines.length, "line")}`,
    })
    setAdded(true)
  }
  return (
    <>
      <Hint label="Adds the log to your message">
        <Button variant="ghost" size="xs" disabled={pending} onClick={() => void add()}>
          {pending && <Spinner />}
          {added ? "Added to your message" : "Ask the agent to fix it"}
        </Button>
      </Hint>
      {error !== undefined && <p className="w-full pl-6 text-xs text-destructive">{error}</p>}
    </>
  )
}

const duration = (startedAt: string | null, finishedAt: string | null): string | null => {
  if (startedAt === null || finishedAt === null) return null
  const seconds = Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 1000)
  if (!Number.isFinite(seconds) || seconds < 0) return null
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}
