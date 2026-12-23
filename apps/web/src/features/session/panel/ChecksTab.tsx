import {
  type BranchPublication,
  type CheckStatus,
  type Forge,
  type PullRequestCheck,
  type Session,
  type SessionId,
  checkLogMessage,
  plural,
} from "@humanity/contracts"
import { cn } from "cn"
import { useState } from "react"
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
import { AsyncView } from "@/components/AsyncView"
import { PanelEmpty } from "@/components/PanelEmpty"
import type { InsertBlock } from "@/features/chat/blocks"
import { ForgeLink } from "./ForgeLink.tsx"
import { checksPhrase, summarizeChecks } from "./publication.ts"
import { usePullRequestFeed } from "./usePullRequestFeed.ts"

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

const OVERALL = {
  failure: { word: "Failing", status: "failure" },
  pending: { word: "Running", status: "running" },
  success: { word: "All checks passed", status: "success" },
} as const

export function ChecksTab({
  session,
  publication,
  onInsert,
}: {
  readonly session: Session
  readonly publication: BranchPublication
  readonly onInsert?: InsertBlock | undefined
}) {
  const feed = usePullRequestFeed(session.id, publication.branch)
  return (
    <AsyncView result={feed} errorTitle="Could not load the checks">
      {(value) => (
        <Pipeline
          checks={value.checks}
          forge={publication.forge}
          sessionId={session.id}
          onInsert={onInsert}
        />
      )}
    </AsyncView>
  )
}

function Pipeline({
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
  const summary = summarizeChecks(checks)
  if (summary.overall === "none") {
    return <PanelEmpty>No checks reported for the latest commit.</PanelEmpty>
  }
  const overall = OVERALL[summary.overall]
  const { Icon, className } = CHECK_ICON[overall.status]
  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-center gap-1.5 text-sm">
        <Icon className={cn("size-4 shrink-0", className)} aria-hidden />
        <span className="font-medium">{overall.word}</span>
        <span className="truncate text-xs text-muted-foreground">{checksPhrase(checks)}</span>
      </p>
      <ol className="flex flex-col">
        {checks.map((check, index) => (
          <CheckStep
            key={`${check.name}-${index}`}
            check={check}
            forge={forge}
            last={index === checks.length - 1}
            sessionId={sessionId}
            onInsert={onInsert}
          />
        ))}
      </ol>
    </div>
  )
}

function CheckStep({
  check,
  forge,
  last,
  sessionId,
  onInsert,
}: {
  readonly check: PullRequestCheck
  readonly forge: Forge | null
  readonly last: boolean
  readonly sessionId: SessionId
  readonly onInsert: InsertBlock | undefined
}) {
  const { Icon, className, label } = CHECK_ICON[check.status]
  const took = duration(check.startedAt, check.finishedAt)
  const detail = [took === null ? label : `${label} in ${took}`, check.description]
    .filter((part) => part !== null && part !== "")
    .join(" · ")
  return (
    <li className={cn("group/step relative flex gap-3", !last && "pb-4")}>
      {!last && <span aria-hidden className="absolute top-6 bottom-0.5 left-2.5 w-px bg-border" />}
      <Icon className={cn("size-5 shrink-0", className)} aria-label={label} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{check.name}</span>
          {check.url !== null && (
            <ForgeLink
              url={check.url}
              forge={forge}
              label={`Open ${check.name}`}
              className="-my-1 opacity-70 group-hover/step:opacity-100"
            />
          )}
        </div>
        <span
          className={cn(
            "text-xs",
            check.status === "failure" ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {detail}
        </span>
        {check.status === "failure" && onInsert !== undefined && (
          <AddLogButton sessionId={sessionId} name={check.name} onInsert={onInsert} />
        )}
      </div>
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
    <div className="flex flex-col items-start gap-1 pt-1">
      <Button variant="outline" size="xs" disabled={pending} onClick={() => void add()}>
        {pending && <Spinner />}
        {added ? "Added to your message" : "Add its log to my message"}
      </Button>
      {error !== undefined && <span className="text-xs text-destructive">{error}</span>}
    </div>
  )
}

const duration = (startedAt: string | null, finishedAt: string | null): string | null => {
  if (startedAt === null || finishedAt === null) return null
  const seconds = Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 1000)
  if (!Number.isFinite(seconds) || seconds < 0) return null
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}
