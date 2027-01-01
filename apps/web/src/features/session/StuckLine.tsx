import { type Session, stuckRunOf, type ToolCall } from "@humanity/contracts"
import { Repeat, X } from "lucide-react"
import { useMemo, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { NowAction, NowLine } from "@/features/chat/NowLine"
import { useAction } from "@/lib/useAction"
import { interruptAtom } from "./atoms.ts"
import { useDismissedStuck } from "./stuckRuns.ts"
import { reportFailure } from "./threadFailure.ts"

const MAX_SHOWN = 6_000

export function StuckLine({
  session,
  toolCalls,
  onSwitch,
}: {
  readonly session: Session
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly onSwitch: (() => void) | undefined
}) {
  const [inspecting, setInspecting] = useState(false)
  const pause = useAction(interruptAtom)
  const run = useMemo(
    () =>
      stuckRunOf(
        Object.values(toolCalls).toSorted((a, b) => a.startedAt.localeCompare(b.startedAt)),
      ),
    [toolCalls],
  )
  const { dismissed, dismiss } = useDismissedStuck(session.id, run?.key)
  const working = session.status === "running"
  if (run === undefined || dismissed || (!working && !inspecting)) return null
  const stop = async () =>
    reportFailure(
      session.id,
      "The agent was not paused.",
      await pause.run({ payload: { sessionId: session.id } }),
    )
  return (
    <>
      <NowLine
        icon={<Repeat />}
        tone="warning"
        title={`${run.command.length > 60 ? `${run.command.slice(0, 59)}…` : run.command} failed the same way ${run.count} times.`}
        detail={run.failure}
      >
        <NowAction onClick={() => setInspecting(true)}>Inspect</NowAction>
        <IconButton
          variant="ghost"
          size="icon-xs"
          label="Dismiss"
          className="-my-1 text-muted-foreground"
          onClick={dismiss}
        >
          <X />
        </IconButton>
      </NowLine>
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
          {(working || onSwitch !== undefined) && (
            <DialogFooter>
              {working && (
                <Button variant="muted" disabled={pause.pending} onClick={() => void stop()}>
                  Pause
                </Button>
              )}
              {onSwitch !== undefined && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setInspecting(false)
                    onSwitch()
                  }}
                >
                  Switch model
                </Button>
              )}
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
