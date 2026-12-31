import { useAtomValue } from "@effect/atom-react"
import {
  goalGoesOn,
  plural,
  PROVIDER_NAMES,
  RESUME_MESSAGE,
  type Session,
} from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { ChevronRight, Clock } from "lucide-react"
import { type ComponentProps, useState } from "react"
import { Button } from "@/components/ui/button"
import { statusForNews } from "@/features/notifications/notify"
import { useOpenBeside } from "@/features/panes/openBeside"
import {
  allSessionsAtom,
  goalAtom,
  interruptAtom,
  sendMessageAtom,
  sendQueuedNowAtom,
  sessionStableViewAtom,
  stopTaskAtom,
} from "@/features/session/atoms"
import { isBusy, threadNames } from "@/features/session/state"
import { ThreadStatus } from "@/features/session/ThreadStatus"
import { useAction } from "@/lib/useAction"
import { sendToComposer, useHasComposer } from "./composerBus.ts"
import { citation } from "./blocks.ts"
import { Expand } from "@/components/motion/Expand"

export function AgentTeam({
  session,
  reply,
}: {
  readonly session: Session
  readonly reply: string
}) {
  const sessions = useAtomValue(allSessionsAtom)
  const current = useAtomValue(sessionStableViewAtom(session.id))
  const openBeside = useOpenBeside()
  const interrupt = useAction(interruptAtom)
  const stop = useAction(stopTaskAtom)
  const resume = useAction(sendMessageAtom)
  const startNow = useAction(sendQueuedNowAtom)
  const goals = useAction(goalAtom)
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
  const all = AsyncResult.isSuccess(sessions) ? sessions.value : []
  const children = all
    .filter(
      (s) =>
        s.parentId === session.id &&
        s.relation === "opened" &&
        !s.archivedAt &&
        s.status !== "ended",
    )
    .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
  const view = AsyncResult.isSuccess(current) ? current.value : undefined
  const tasks = view?.tasks.filter((t) => t.kind === "agent") ?? []
  const count = children.length + tasks.length
  if (!count) return null
  const active = children.filter((child) => isBusy(child.status))
  const pending = children.filter((child) => child.status === "waiting_for_human").length
  const later = children.filter((child) => child.startsAfter !== undefined).length
  const working = active.length - pending + tasks.length
  const summary = [
    plural(count, "agent"),
    ...(working > 0 ? [working + " working"] : []),
    ...(pending > 0 ? [pending + " need" + (pending === 1 ? "s" : "") + " input"] : []),
    ...(later > 0 ? [later + " not started"] : []),
  ].join(" · ")
  const error = interrupt.error ?? stop.error ?? resume.error ?? startNow.error ?? goals.error
  const stopTeam = async () => {
    if (goalGoesOn(view?.goal?.status))
      await goals.run({ payload: { sessionId: session.id, command: { _tag: "pause" } } })
    if (isBusy(session.status)) await interrupt.run({ payload: { sessionId: session.id } })
    for (const child of active) await interrupt.run({ payload: { sessionId: child.id } })
  }
  const actionOf = (child: Session) =>
    isBusy(child.status) ? (
      <RowAction onClick={() => void interrupt.run({ payload: { sessionId: child.id } })}>
        Stop
      </RowAction>
    ) : child.startsAfter !== undefined ? (
      <RowAction
        disabled={startNow.pending}
        onClick={() =>
          void startNow.run({
            payload: { sessionId: child.id, queuedId: child.startsAfter!.queuedId },
          })
        }
      >
        Start now
      </RowAction>
    ) : child.status === "interrupted" || child.status === "error" ? (
      <RowAction
        disabled={resume.pending}
        onClick={() => void resume.run({ payload: { sessionId: child.id, text: RESUME_MESSAGE } })}
      >
        Resume
      </RowAction>
    ) : null
  return (
    <div className="min-w-0 text-2sm text-muted-foreground">
      <div className="flex min-h-6 items-center gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="flex cursor-pointer items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {summary}
          <ChevronRight
            className={cn("size-3.5 transition-transform duration-200", expanded && "rotate-90")}
          />
        </button>
        {expanded && active.length > 0 && (
          <RowAction disabled={interrupt.pending} onClick={() => void stopTeam()}>
            Stop all
          </RowAction>
        )}
      </div>
      <Expand open={expanded}>
        <div className="mt-1 ml-1.5 space-y-1 border-l pl-3">
          {children.map((child) => (
            <div className="flex min-h-6 min-w-0 items-center gap-2" key={child.id}>
              {child.startsAfter === undefined ? (
                <ThreadStatus status={statusForNews(child)} iconOnly />
              ) : (
                <Clock aria-hidden className="size-3.5 shrink-0" />
              )}
              <button
                type="button"
                className="min-w-0 cursor-pointer truncate rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                onClick={() => openBeside(child)}
              >
                {child.title}
              </button>
              <span className="min-w-0 shrink-0 truncate text-xs">
                {child.startsAfter === undefined
                  ? PROVIDER_NAMES[child.provider]
                  : "after " + threadNames(child.startsAfter.threads, all)}
              </span>
              {actionOf(child)}
            </div>
          ))}
          {tasks.map((t) => (
            <div className="flex min-h-6 min-w-0 items-center gap-2" key={t.id}>
              <ThreadStatus status="running" iconOnly />
              <span className="truncate">
                {t.title} · {t.activity ?? "Working"}
              </span>
              {view?.capabilities?.stopTask && (
                <RowAction
                  onClick={() =>
                    void stop.run({ payload: { sessionId: session.id, taskId: t.id } })
                  }
                >
                  Stop
                </RowAction>
              )}
            </div>
          ))}
        </div>
      </Expand>
      {error && (
        <p role="alert" className="mt-1 text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

function RowAction(props: ComponentProps<typeof Button>) {
  return <Button type="button" size="xs" variant="ghost" className="ml-auto" {...props} />
}
