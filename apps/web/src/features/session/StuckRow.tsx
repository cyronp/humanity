import { type Session, stuckRunOf, type ToolCall } from "@humanity/contracts"
import { ArrowLeftRight, ListTree, Pause, Repeat, X } from "lucide-react"
import { useMemo, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { ShelfError, ShelfRow } from "@/features/chat/ComposerShelf"
import { useAction } from "@/lib/useAction"
import { interruptAtom } from "./atoms.ts"

/** Kept for the window's life, so leaving the thread does not bring a dismissed one back. */
const dismissedRuns = new Set<string>()

const MAX_SHOWN = 6_000

export function StuckRow({
  session,
  toolCalls,
  onSwitch,
}: {
  readonly session: Session
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly onSwitch: (() => void) | undefined
}) {
  const [, redraw] = useState(0)
  const [inspecting, setInspecting] = useState(false)
  const pause = useAction(interruptAtom)
  const run = useMemo(
    () =>
      stuckRunOf(
        Object.values(toolCalls).toSorted((a, b) => a.startedAt.localeCompare(b.startedAt)),
      ),
    [toolCalls],
  )
  const key = `${session.id}\n${run?.key ?? ""}`
  const working = session.status === "running"
  if (run === undefined || dismissedRuns.has(key) || (!working && !inspecting)) return null
  return (
    <>
      <ShelfRow
        icon={<Repeat />}
        tone="warning"
        title={`${run.command.length > 60 ? `${run.command.slice(0, 59)}…` : run.command} failed the same way ${run.count} times.`}
        detail={run.failure}
      >
        <Button type="button" variant="outline" size="xs" onClick={() => setInspecting(true)}>
          <ListTree />
          Inspect attempts
        </Button>
        {working && (
          <IconButton
            type="button"
            variant="muted"
            size="icon-xs"
            label="Pause"
            tooltip="Pause the agent. Your next message goes on from here."
            disabled={pause.pending}
            onClick={() => void pause.run({ payload: { sessionId: session.id } })}
          >
            <Pause />
          </IconButton>
        )}
        {onSwitch !== undefined && (
          <IconButton
            type="button"
            variant="muted"
            size="icon-xs"
            label="Switch model"
            onClick={onSwitch}
          >
            <ArrowLeftRight />
          </IconButton>
        )}
        <IconButton
          type="button"
          variant="muted"
          size="icon-xs"
          label="Dismiss"
          onClick={() => {
            dismissedRuns.add(key)
            redraw((count) => count + 1)
          }}
        >
          <X />
        </IconButton>
      </ShelfRow>
      <ShelfError
        title="The agent was not paused."
        message={pause.error}
        onDismiss={() => pause.setError(undefined)}
      />
      <Dialog open={inspecting} onOpenChange={setInspecting}>
        <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Attempts that failed the same way</DialogTitle>
            <DialogDescription className="font-mono wrap-anywhere">{run.command}</DialogDescription>
          </DialogHeader>
          <ScrollArea className="well min-h-0 flex-1 smooth-16" viewportClassName="p-3.5">
            <ol className="flex flex-col gap-4">
              {run.attempts.toReversed().map((id, index) => {
                const call = toolCalls[id]
                const output = call?.output?.content ?? ""
                return (
                  <li key={id} className="flex flex-col gap-1.5">
                    <p className="text-2sm font-medium">
                      Attempt {run.attempts.length - index}
                      {call !== undefined && (
                        <span className="font-normal text-muted-foreground">
                          {" "}
                          at {new Date(call.startedAt).toLocaleTimeString()}
                        </span>
                      )}
                    </p>
                    <pre className="font-mono text-xs whitespace-pre-wrap wrap-anywhere text-muted-foreground">
                      {output === "" ? "It printed nothing." : output.slice(-MAX_SHOWN)}
                    </pre>
                  </li>
                )
              })}
            </ol>
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </>
  )
}
