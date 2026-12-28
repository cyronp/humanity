import {
  type RunningTaskKind,
  type SessionId,
  todoNow,
  todoProgress,
  todoStep,
} from "@humanity/contracts"
import { cn } from "cn"
import { Bot, ChevronDown, ListTodo, LoaderCircle, Square, Terminal } from "lucide-react"
import { type ReactNode, useState } from "react"
import { PixelLoader } from "@/components/brand/PixelLoader"
import { IconButton } from "@/components/IconButton"
import { Spinner } from "@/components/ui/spinner"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Checklist } from "@/features/chat/Checklist"
import { ShelfError, ShelfRow } from "@/features/chat/ComposerShelf"
import { formatWorked } from "@/features/chat/turns"
import { useNow } from "@/lib/elapsed"
import { useAction } from "@/lib/useAction"
import { type RunningItem, runningItems, type ThreadActivity } from "./activity.ts"
import { useThreadActivity } from "./activityContext.ts"
import { stopTaskAtom } from "./atoms.ts"

export function ActivityRow({ sessionId }: { readonly sessionId: SessionId }) {
  const activity = useThreadActivity()
  const { plan, tasks, calls } = activity
  return plan === undefined && tasks.length === 0 && calls.length === 0 ? null : (
    <LiveActivity sessionId={sessionId} activity={activity} />
  )
}

function LiveActivity({
  sessionId,
  activity,
}: {
  readonly sessionId: SessionId
  readonly activity: ThreadActivity
}) {
  const now = useNow(1000)
  const [open, setOpen] = useState(false)
  const stop = useAction(stopTaskAtom)
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set())
  const { plan } = activity
  const items = runningItems(activity, now)
  const progress = plan === undefined ? undefined : todoProgress(plan.items)
  if (progress === undefined && items.length === 0) return null
  const [only] = progress === undefined && items.length === 1 ? items : []
  const running = `${items.length} running`

  const stopOne = async (taskId: string) => {
    setStopping((current) => new Set(current).add(taskId))
    await stop.run({ payload: { sessionId, taskId } })
    setStopping((current) => new Set([...current].filter((id) => id !== taskId)))
  }
  const controls = (item: RunningItem) => (
    <RunningControls
      item={item}
      now={now}
      stopping={item.taskId !== undefined && stopping.has(item.taskId)}
      onStop={(taskId) => void stopOne(taskId)}
    />
  )

  return (
    <>
      <div className="flex flex-col">
        <ShelfRow
          role="group"
          label="What the agent is doing"
          icon={progress === undefined ? <PixelLoader className="text-foreground" /> : <ListTodo />}
          title={
            progress !== undefined
              ? `${todoStep(progress)}${progress.current === undefined ? "" : ":"}`
              : only !== undefined
                ? "In the background:"
                : `${running}:`
          }
          detail={
            progress !== undefined
              ? todoNow(progress)
              : only !== undefined
                ? only.title
                : items.map((item) => item.title).join(", ")
          }
        >
          {only !== undefined ? (
            controls(only)
          ) : (
            <>
              {progress !== undefined && items.length > 0 && (
                <span className="px-1 text-xs text-muted-foreground tabular-nums">{running}</span>
              )}
              <IconButton
                type="button"
                variant="muted"
                size="icon-xs"
                label={
                  open ? "Close the list" : progress === undefined ? "Show each" : "Show the plan"
                }
                aria-expanded={open}
                onClick={() => setOpen(!open)}
              >
                <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
              </IconButton>
            </>
          )}
        </ShelfRow>
        {open && only === undefined && (
          <ScrollArea viewportClassName="max-h-72 scroll-fade-y pb-1.5 [&>div]:flex! [&>div]:flex-col">
            {plan !== undefined && (
              <Checklist items={plan.items} className="pr-3.75 pl-3.75 text-xs/4.5" />
            )}
            {plan !== undefined && items.length > 0 && (
              <span aria-hidden="true" className="mx-3.75 my-1.5 h-px shrink-0 bg-border" />
            )}
            {items.length > 0 && (
              <ul aria-label={running} className="flex min-w-0 flex-col">
                {items.map((item) => (
                  <li
                    key={item.key}
                    className="flex min-h-7 min-w-0 items-center gap-2 pr-1.5 pl-3.75 text-xs/4.5"
                  >
                    <span className="flex shrink-0 text-muted-foreground [&_svg]:size-3.5">
                      {KIND_ICON[item.kind]}
                    </span>
                    <span className="min-w-0 truncate text-foreground" title={item.title}>
                      {item.title}
                    </span>
                    {item.detail !== undefined && (
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">
                        {item.detail}
                      </span>
                    )}
                    <span className="ml-auto flex shrink-0 items-center gap-0.5">
                      {controls(item)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </ScrollArea>
        )}
      </div>
      <ShelfError
        title="It is still running."
        message={stop.error}
        onDismiss={() => stop.setError(undefined)}
      />
    </>
  )
}

const KIND_ICON: Readonly<Record<RunningTaskKind, ReactNode>> = {
  agent: <Bot />,
  command: <Terminal />,
  other: <LoaderCircle />,
}

function RunningControls({
  item,
  now,
  stopping,
  onStop,
}: {
  readonly item: RunningItem
  readonly now: number
  readonly stopping: boolean
  readonly onStop: (taskId: string) => void
}) {
  const { taskId } = item
  return (
    <>
      <span className="px-1 text-xs text-muted-foreground tabular-nums">
        {formatWorked(now - Date.parse(item.startedAt))}
      </span>
      {taskId === undefined ? (
        <span aria-hidden="true" className="size-6" />
      ) : (
        <IconButton
          type="button"
          variant="muted"
          size="icon-xs"
          label={stopping ? "Stopping" : "Stop"}
          tooltip={stopping ? undefined : "Stop only this"}
          disabled={stopping}
          onClick={() => onStop(taskId)}
        >
          {stopping ? <Spinner className="size-3" /> : <Square className="size-2.5 fill-current" />}
        </IconButton>
      )}
    </>
  )
}
