import { conflictsPrompt, type RebaseConflicts } from "@humanity/contracts"
import { Cause, Exit, Predicate } from "effect"
import { FileWarning, Sparkles } from "lucide-react"
import { Hinted } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { requestOpenFile } from "@/features/files/openRequest"
import { sendToComposer } from "@/features/chat/composerBus"

export const conflictsIn = (exit: Exit.Exit<unknown, unknown>): RebaseConflicts | undefined => {
  if (Exit.isSuccess(exit)) return undefined
  const error: unknown = Cause.squash(exit.cause)
  if (!Predicate.isTagged(error, "SyncUnavailable")) return undefined
  const conflicts = (error as { readonly conflicts?: RebaseConflicts }).conflicts
  return conflicts
}

export function SyncConflicts({
  sessionId,
  conflicts,
  canAsk,
  onDone,
}: {
  readonly sessionId: string
  readonly conflicts: RebaseConflicts
  readonly canAsk: boolean
  readonly onDone: () => void
}) {
  return (
    <div className="flex flex-col gap-3 p-3 text-2sm">
      <div className="flex items-start gap-2">
        <FileWarning className="mt-0.5 size-4 shrink-0 text-warning" />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="font-medium">Sync stopped on conflicts</p>
          <p className="text-2sm text-muted-foreground">
            Replaying {conflicts.branch} onto {conflicts.target} conflicts in{" "}
            {conflicts.files.length === 1 ? "one file" : `${conflicts.files.length} files`}. Nothing
            was changed.
          </p>
        </div>
      </div>
      <ScrollArea className="well smooth-12" viewportClassName="max-h-40">
        <ul className="flex flex-col p-1">
          {conflicts.files.map((file) => (
            <li key={file}>
              <button
                type="button"
                onClick={() => {
                  requestOpenFile(sessionId, file)
                  onDone()
                }}
                className="w-full truncate rounded-lg px-2 py-1 text-left font-mono text-xs hover:bg-foreground/8"
                title={`Open ${file}`}
                dir="rtl"
              >
                <bdi>{file}</bdi>
              </button>
            </li>
          ))}
        </ul>
      </ScrollArea>
      <Hinted hint={canAsk ? null : "Wait for the agent to finish its turn"} className="self-end">
        <Button
          size="sm"
          className="h-8 self-end rounded-full px-3"
          disabled={!canAsk}
          onClick={() => {
            sendToComposer(sessionId, conflictsPrompt(conflicts))
            onDone()
          }}
        >
          <Sparkles />
          Ask agent to resolve conflicts
        </Button>
      </Hinted>
    </div>
  )
}
