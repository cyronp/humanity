import { useAtomSet } from "@effect/atom-react"
import {
  type ArenaCombinePick,
  type CompareRun,
  plural,
  type Session,
  type SessionId,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { GitMerge } from "lucide-react"
import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Spinner } from "@/components/ui/spinner"
import { ChangeCount } from "@/features/diff/FileDiffView"
import { combineArenaRunsAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { collectCombinableFiles } from "./arena.ts"

export function ArenaCombinePanel({
  groupId,
  projectId,
  runs,
  nameOf,
  onCombined,
  onClose,
}: {
  readonly groupId: string
  readonly projectId: string
  readonly runs: ReadonlyArray<CompareRun>
  readonly nameOf: (session: Session) => string
  readonly onCombined: (combined: Session) => void
  readonly onClose: () => void
}) {
  const combine = useAtomSet(combineArenaRunsAtom, { mode: "promiseExit" })
  const files = useMemo(() => collectCombinableFiles(runs), [runs])
  const sessionById = useMemo(
    () => new Map(runs.map((run) => [run.session.id, run.session])),
    [runs],
  )
  const [selected, setSelected] = useState<Readonly<Record<string, SessionId | null>>>(() =>
    Object.fromEntries(files.map((file) => [file.filePath, file.sources[0]?.sessionId ?? null])),
  )
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()

  const picks: ReadonlyArray<ArenaCombinePick> = files.flatMap((file) => {
    const chosen = selected[file.filePath]
    return chosen == null ? [] : [{ filePath: file.filePath, sessionId: chosen }]
  })

  const submit = async () => {
    if (picks.length === 0) return
    setPending(true)
    setError(undefined)
    const exit = await combine({
      payload: { groupId, picks: [...picks] },
      reactivityKeys: [keys.sessions(projectId), keys.git(projectId)],
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    onCombined(exit.value)
  }

  return (
    <div
      className="mx-1 mt-1 space-y-2.5 rounded-xl border bg-background/85 p-3 text-xs"
      role="region"
      aria-label="Combine files from Arena runs"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-medium text-2sm">
          <GitMerge className="size-3.5" />
          <span>Combine selected files in a fresh worktree</span>
        </div>
        <Button variant="ghost" size="xs" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
      </div>
      <p className="text-muted-foreground">
        Choose which candidate supplies each file. Overlapping files are resolved per file, then
        verified against the Arena checks.
      </p>

      {error !== undefined && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}

      <div className="well max-h-60 divide-y divide-border/50 overflow-auto p-1 smooth-16">
        {files.map((file) => {
          const pickedId = selected[file.filePath] ?? null
          const overlap = file.sources.length > 1
          return (
            <div
              key={file.filePath}
              className="flex flex-wrap items-center justify-between gap-2 px-2 py-1.5"
            >
              <label className="flex min-w-0 items-center gap-2">
                <Checkbox
                  checked={pickedId !== null}
                  onCheckedChange={(checked) =>
                    setSelected((prev) => ({
                      ...prev,
                      [file.filePath]:
                        checked === true ? (file.sources[0]?.sessionId ?? null) : null,
                    }))
                  }
                />
                <span className="truncate font-mono">{file.filePath}</span>
                {overlap && (
                  <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[11px] text-warning">
                    Overlap
                  </span>
                )}
              </label>
              <div className="flex flex-wrap items-center gap-1">
                {file.sources.map((source) => {
                  const candidate = sessionById.get(source.sessionId)
                  const label = candidate === undefined ? source.sessionId : nameOf(candidate)
                  const active = pickedId === source.sessionId
                  return (
                    <button
                      key={source.sessionId}
                      type="button"
                      onClick={() =>
                        setSelected((prev) => ({ ...prev, [file.filePath]: source.sessionId }))
                      }
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                        active
                          ? "border-primary bg-primary/15 text-foreground"
                          : "border-border/70 text-muted-foreground hover:bg-accent",
                      )}
                    >
                      <span>{label}</span>
                      <ChangeCount added={source.added} removed={source.removed} />
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="text-muted-foreground">
          {plural(picks.length, "file")} selected from{" "}
          {plural(new Set(picks.map((pick) => pick.sessionId)).size, "candidate")}
        </span>
        <Button
          size="sm"
          className="h-8 rounded-full px-3"
          disabled={picks.length === 0 || pending}
          onClick={() => void submit()}
        >
          {pending && <Spinner />}
          Combine & verify
        </Button>
      </div>
    </div>
  )
}
