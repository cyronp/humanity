import { useAtomSet } from "@effect/atom-react"
import {
  type ArenaApplyPreview,
  type ArenaApplyResult,
  plural,
  type Session,
} from "@humanity/contracts"
import { Exit } from "effect"
import { AlertTriangle, CheckCircle2, ShieldCheck } from "lucide-react"
import { useEffect, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { FileDiffView } from "@/features/diff/FileDiffView"
import { applyArenaRunAtom, previewArenaApplyAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"

export function ArenaApplyPanel({
  groupId,
  session,
  modelName,
  onApplied,
  onClose,
}: {
  readonly groupId: string
  readonly session: Session
  readonly modelName: string
  readonly onApplied: (result: ArenaApplyResult) => void
  readonly onClose: () => void
}) {
  const previewRpc = useAtomSet(previewArenaApplyAtom, { mode: "promiseExit" })
  const applyRpc = useAtomSet(applyArenaRunAtom, { mode: "promiseExit" })
  const [preview, setPreview] = useState<ArenaApplyPreview>()
  const [applying, setApplying] = useState(false)
  const [error, setError] = useState<string>()
  const [recovery, setRecovery] = useState(true)
  const [openFile, setOpenFile] = useState<string>()
  const checkboxId = useId()
  const loading = preview === undefined && error === undefined

  useEffect(() => {
    let live = true
    void previewRpc({ payload: { groupId, sessionId: session.id } }).then((exit) => {
      if (!live) return
      if (Exit.isFailure(exit)) {
        setError(describeCause(exit.cause))
      } else {
        setPreview(exit.value)
      }
    })
    return () => {
      live = false
    }
  }, [groupId, previewRpc, session.id])

  const apply = async () => {
    setApplying(true)
    setError(undefined)
    const exit = await applyRpc({
      payload: { groupId, sessionId: session.id, createRecoveryPoint: recovery },
      reactivityKeys: [keys.git(session.projectId), keys.sessions(session.projectId)],
    })
    setApplying(false)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    onApplied(exit.value)
  }

  return (
    <div
      className="mx-1 mt-1 space-y-2.5 rounded-xl border bg-background/85 p-3 text-xs"
      role="region"
      aria-label={`Apply ${modelName} to original branch`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="font-medium text-2sm">
          Apply {modelName} to{" "}
          <span className="font-mono">
            {preview?.targetBranch ?? preview?.baseBranch ?? "checkout"}
          </span>
        </div>
        <Button variant="ghost" size="xs" onClick={onClose} disabled={applying}>
          Cancel
        </Button>
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-muted-foreground">
          <Spinner />
          <span>Checking patch against checkout…</span>
        </div>
      )}

      {error !== undefined && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}

      {preview !== undefined && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
            <span>{plural(preview.files.length, "file")} in patch</span>
            <span>· Base {preview.baseCommit.slice(0, 8)}</span>
            {preview.parentAdvanced && (
              <span className="rounded bg-warning/15 px-1.5 py-0.5 text-warning">
                Parent branch moved to {preview.currentHead.slice(0, 8)}
              </span>
            )}
            {preview.parentDirtyFiles.length > 0 && (
              <span className="rounded bg-muted px-1.5 py-0.5">
                {plural(preview.parentDirtyFiles.length, "uncommitted file")} in checkout
              </span>
            )}
          </div>

          {preview.overlappingFiles.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-2 text-warning">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>
                Checkout has uncommitted edits overlapping with this patch:{" "}
                <span className="font-mono">{preview.overlappingFiles.join(", ")}</span>
              </span>
            </div>
          )}

          {preview.tamperedPaths.length > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-2 text-warning">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>
                This candidate edited baseline test or harness files:{" "}
                <span className="font-mono">
                  {preview.tamperedPaths.map((item) => item.path).join(", ")}
                </span>
              </span>
            </div>
          )}

          {!preview.canApplyCleanly && preview.conflictDetail !== null && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-2 text-destructive">
              <p className="font-medium">Cannot apply cleanly</p>
              <pre className="mt-1 max-h-28 overflow-auto font-mono text-[11px] whitespace-pre-wrap">
                {preview.conflictDetail}
              </pre>
            </div>
          )}

          {preview.canApplyCleanly && (
            <div className="flex items-center gap-1.5 text-success">
              <CheckCircle2 className="size-3.5 shrink-0" />
              <span>
                Applies cleanly without overwriting unrelated uncommitted edits. Alternative runs
                stay available.
              </span>
            </div>
          )}

          {preview.files.length > 0 && (
            <div className="well max-h-60 overflow-auto p-1 smooth-16">
              {preview.files.map((file) => (
                <FileDiffView
                  key={file.filePath}
                  file={file}
                  flat
                  editorRoot={session.worktreePath}
                  open={openFile === file.filePath}
                  onOpenChange={(open) => setOpenFile(open ? file.filePath : undefined)}
                />
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <Checkbox
                id={checkboxId}
                checked={recovery}
                onCheckedChange={(checked) => setRecovery(checked === true)}
              />
              <Label
                htmlFor={checkboxId}
                className="flex items-center gap-1 text-xs font-normal text-muted-foreground"
              >
                <ShieldCheck className="size-3.5" />
                <span>Create a recovery point before applying</span>
              </Label>
            </div>
            <Button
              size="sm"
              className="h-8 rounded-full px-3"
              disabled={!preview.canApplyCleanly || applying}
              onClick={() => void apply()}
            >
              {applying && <Spinner />}
              Apply patch
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
