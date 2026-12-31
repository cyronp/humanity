import { useAtomValue } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { Link } from "@tanstack/react-router"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { useMemo } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { foldRuns } from "@/features/compare/runs"
import { allSessionsAtom } from "@/features/session/atoms"
import { useAllTelemetry } from "@/features/telemetry/atoms"
import { briefingOf } from "./briefing.ts"

/** One line on what the agents are up to. Each part opens the first thread it counts. */
export function HomePulse() {
  const result = useAtomValue(allSessionsAtom)
  const telemetry = useAllTelemetry()
  const sessions = AsyncResult.isSuccess(result) ? result.value : undefined
  const briefing = useMemo(
    () => (sessions === undefined ? undefined : briefingOf(foldRuns(sessions), telemetry)),
    [sessions, telemetry],
  )
  if (briefing === undefined) return null
  const { needsYou, working, ready } = briefing
  return (
    <div className="mt-3 animate-in fade-in-0 duration-150 ease-out flex min-h-7 flex-wrap justify-center gap-1">
      <PulseLink
        threads={needsYou}
        label={needsYou.length === 1 ? "needs you" : "need you"}
        className="text-warning hover:text-warning"
      />
      <PulseLink threads={working} label="working" />
      <PulseLink threads={ready} label="to review" />
    </div>
  )
}

function PulseLink({
  threads,
  label,
  className,
}: {
  readonly threads: ReadonlyArray<Session>
  readonly label: string
  readonly className?: string
}) {
  const [first] = threads
  if (first === undefined) return null
  return (
    <Hint label={`Open “${first.title}”`}>
      <Button asChild variant="muted" size="sm" className={cn("tabular-nums", className)}>
        <Link
          to="/projects/$projectId/sessions/$sessionId"
          params={{ projectId: first.projectId, sessionId: first.id }}
        >
          {threads.length} {label}
        </Link>
      </Button>
    </Hint>
  )
}
