import type { MemoryExportPreview, ProjectId } from "@humanity/contracts"
import { computeHunks } from "@humanity/diff"
import { Exit } from "effect"
import { type FormEvent, useId, useState } from "react"
import { FeatureDialog } from "@/components/FeatureDialog"
import { InlineError } from "@/components/InlineError"
import { LabeledField } from "@/components/LabeledField"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { FileDiffView } from "@/features/diff/FileDiffView"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import {
  exportMemoryAtom,
  importMemoryAtom,
  memoryExportPreviewAtom,
  memoryFilesDialog,
} from "./atoms.ts"

export function MemoryFilesDialog() {
  return (
    <FeatureDialog
      state={memoryFilesDialog}
      className="sm:max-w-2xl"
      title="Memory as Markdown"
      description="Write the approved entries to a file of the project, or read one. What you read waits for your approval."
    >
      {({ projectId }, close) => (
        <MemoryFiles key={projectId} projectId={projectId} onDone={close} />
      )}
    </FeatureDialog>
  )
}

function MemoryFiles({
  projectId,
  onDone,
}: {
  readonly projectId: ProjectId
  readonly onDone: () => void
}) {
  const id = useId()
  const [path, setPath] = useState("MEMORY.md")
  const [preview, setPreview] = useState<MemoryExportPreview>()
  const [done, setDone] = useState<string>()
  const look = useAction(memoryExportPreviewAtom)
  const write = useAction(exportMemoryAtom)
  const read = useAction(importMemoryAtom)
  const pending = look.pending || write.pending || read.pending
  const error = write.error ?? read.error ?? look.error

  const start = () => {
    setDone(undefined)
    setPreview(undefined)
    for (const action of [look, write, read]) action.setError(undefined)
  }

  const show = async (event: FormEvent) => {
    event.preventDefault()
    start()
    const exit = await look.run({ payload: { projectId, path: path.trim() } })
    if (Exit.isSuccess(exit)) setPreview(exit.value)
  }

  const save = async () => {
    if (preview === undefined) return
    const { before, after } = preview
    const exit = await write.run({ payload: { projectId, path: preview.path, before, after } })
    if (Exit.isFailure(exit)) return
    setPreview(undefined)
    setDone(`Wrote ${preview.path}.`)
  }

  const load = async () => {
    start()
    const exit = await read.run({
      payload: { projectId, path: path.trim() },
      reactivityKeys: [keys.memory],
    })
    if (Exit.isFailure(exit)) return
    const { added, skipped } = exit.value
    setDone(
      `${added === 1 ? "1 entry waits" : `${added} entries wait`} for your approval.` +
        (skipped === 0 ? "" : ` ${skipped} left out: known already, or not safe to keep.`),
    )
  }

  const same = preview !== undefined && preview.before === preview.after
  return (
    <form onSubmit={(event) => void show(event)} className="flex min-h-0 flex-col">
      <ScrollArea className="well min-h-0 flex-1 smooth-16" viewportClassName="p-3.5">
        <div className="flex flex-col gap-4">
          <LabeledField
            label="File"
            htmlFor={`${id}-path`}
            hint="A Markdown file, from the root of the repository."
          >
            <Input
              id={`${id}-path`}
              className="font-mono"
              value={path}
              onChange={(event) => {
                setPath(event.target.value)
                setPreview(undefined)
              }}
            />
          </LabeledField>
          {preview !== undefined &&
            (same ? (
              <p className="text-2sm text-muted-foreground">
                {preview.path} already says exactly this.
              </p>
            ) : (
              <FileDiffView
                open
                file={{
                  filePath: preview.path,
                  kind: preview.exists ? "modify" : "create",
                  binary: false,
                  hunks: computeHunks(preview.before, preview.after),
                }}
              />
            ))}
          <p role="status" className="text-2sm text-muted-foreground empty:hidden">
            {done}
          </p>
        </div>
      </ScrollArea>
      {error !== undefined && <InlineError className="px-3 pt-2">{error}</InlineError>}
      <DialogFooter>
        <Button type="button" variant="muted" onClick={onDone}>
          Close
        </Button>
        <Button
          type="button"
          variant="muted"
          disabled={pending || path.trim() === ""}
          onClick={() => void load()}
        >
          Read this file
        </Button>
        {preview === undefined || same ? (
          <Button type="submit" disabled={pending || path.trim() === ""}>
            Preview the export
          </Button>
        ) : (
          <Button type="button" disabled={pending} onClick={() => void save()}>
            Write {preview.path}
          </Button>
        )}
      </DialogFooter>
    </form>
  )
}
