import { useAtomValue } from "@effect/atom-react"
import { plural, type Session } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { ChevronRight } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { sessionStableViewAtom, stopTaskAtom } from "@/features/session/atoms"
import { ThreadStatus } from "@/features/session/ThreadStatus"
import { useAction } from "@/lib/useAction"
import { sendToComposer, useHasComposer } from "./composerBus.ts"
import { citation } from "./blocks.ts"
import { Expand } from "@/components/motion/Expand"

/** The agent's own sub-agents, and the way back from a side chat. Threads it opened are in its team line. */
export function AgentTeam({
  session,
  reply,
}: {
  readonly session: Session
  readonly reply: string
}) {
  const current = useAtomValue(sessionStableViewAtom(session.id))
  const stop = useAction(stopTaskAtom)
  const [expanded, setExpanded] = useState(true)
  const parentOpen = useHasComposer(session.parentId ?? undefined)
  const [added, setAdded] = useState(false)
  if (session.relation === "side" && session.parentId && reply) {
    const id = session.parentId
    return (
      <Button
        type="button"
        className="self-start"
        variant="outline"
        size="xs"
        disabled={!parentOpen || added}
        onClick={() => {
          const quote = citation(reply)
          setAdded(sendToComposer(id, quote.text, quote.label))
        }}
      >
        {added
          ? "Added to draft"
          : parentOpen
            ? "Add to main chat"
            : "Open the main chat alongside to add"}
      </Button>
    )
  }
  const view = AsyncResult.isSuccess(current) ? current.value : undefined
  const tasks = view?.tasks.filter((task) => task.kind === "agent") ?? []
  if (tasks.length === 0) return null
  return (
    <div className="min-w-0 text-2sm text-muted-foreground">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
        className="flex min-h-6 cursor-pointer items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {plural(tasks.length, "agent")} working
        <ChevronRight
          className={cn("size-3.5 transition-transform duration-200", expanded && "rotate-90")}
        />
      </button>
      <Expand open={expanded}>
        <div className="mt-1 ml-1.5 space-y-1 border-l pl-3">
          {tasks.map((task) => (
            <div className="flex min-h-6 min-w-0 items-center gap-2" key={task.id}>
              <ThreadStatus status="running" iconOnly />
              <span className="truncate">
                {task.title} · {task.activity ?? "Working"}
              </span>
              {view?.capabilities?.stopTask && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() =>
                    void stop.run({ payload: { sessionId: session.id, taskId: task.id } })
                  }
                >
                  Stop
                </Button>
              )}
            </div>
          ))}
        </div>
      </Expand>
      {stop.error !== undefined && (
        <p role="alert" className="mt-1 text-destructive">
          {stop.error}
        </p>
      )}
    </div>
  )
}
