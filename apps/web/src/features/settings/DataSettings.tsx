import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  type BackupState,
  BROWSER_SETTING_KEYS,
  SettingsBundle,
  type SettingsImportReport,
} from "@humanity/contracts"
import { Exit, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArchiveRestore, Download, HardDriveDownload, Trash2, Upload } from "lucide-react"
import { type ChangeEvent, useEffect, useRef, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import {
  backUpAtom,
  backupsAtom,
  deleteBackupAtom,
  exportSettingsAtom,
  formatBytes,
  importSettingsAtom,
  restoreBackupAtom,
} from "@/features/system/atoms"
import { downloadText, fileStamp } from "@/lib/download"
import { describeCause } from "@/lib/errors"
import { formatTimeAgo } from "@/lib/elapsed"
import { HumanityClient } from "@/lib/rpc"
import { readStored, writeStored } from "@/lib/storage"
import {
  SettingsFrame,
  SettingsGroup,
  SettingsPane,
  SettingsRow,
  SettingsRows,
} from "./SettingsLayout.tsx"

const decodeBundle = Schema.decodeUnknownExit(Schema.fromJsonString(SettingsBundle))

const browserSettings = (): Record<string, string> =>
  Object.fromEntries(
    BROWSER_SETTING_KEYS.flatMap((key) => {
      const value = readStored(key)
      return value === null ? [] : [[key, value] as const]
    }),
  )

export function DataSettings() {
  return (
    <SettingsFrame id="settings-data" title="Data">
      <SettingsPane>
        <SettingsTransfer />
        <KeptBefore />
        <Backups />
      </SettingsPane>
    </SettingsFrame>
  )
}

function SettingsTransfer() {
  const exportAll = useAtomSet(exportSettingsAtom, { mode: "promiseExit" })
  const importAll = useAtomSet(importSettingsAtom, { mode: "promiseExit" })
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [report, setReport] = useState<SettingsImportReport>()

  const download = async () => {
    setError(undefined)
    setBusy(true)
    const exit = await exportAll({ payload: undefined })
    setBusy(false)
    if (Exit.isFailure(exit)) return setError(describeCause(exit.cause))
    const bundle = { ...exit.value, browser: browserSettings() }
    downloadText(
      `humanity-settings-${fileStamp(new Date())}.json`,
      `${JSON.stringify(bundle, null, 2)}\n`,
      "application/json",
    )
  }

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ""
    if (file === undefined) return
    setError(undefined)
    setReport(undefined)
    const decoded = decodeBundle(await file.text())
    if (Exit.isFailure(decoded)) {
      setError("That file is not a settings export of Humanity.")
      return
    }
    setBusy(true)
    const exit = await importAll({ payload: { bundle: decoded.value } })
    setBusy(false)
    if (Exit.isFailure(exit)) return setError(describeCause(exit.cause))
    for (const key of BROWSER_SETTING_KEYS) {
      const value = decoded.value.browser[key]
      if (value !== undefined) writeStored(key, value)
    }
    setReport(exit.value)
  }

  return (
    <SettingsGroup title="Your settings">
      <SettingsRows>
        <SettingsRow
          label="Export settings"
          detail="A file for another computer, without tokens, variables or threads"
        >
          <Button variant="outline" size="sm" disabled={busy} onClick={() => void download()}>
            <Download />
            Export
          </Button>
        </SettingsRow>
        <SettingsRow
          label="Import settings"
          detail="Projects that are not on this computer are skipped"
        >
          <input
            ref={input}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => void upload(event)}
          />
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {busy ? <Spinner /> : <Upload />}
            Import…
          </Button>
        </SettingsRow>
      </SettingsRows>
      {report !== undefined && (
        <div role="status" className="flex flex-col gap-1 bg-foreground/5 p-3 text-xs smooth-12">
          <p className="font-medium">Imported.</p>
          {report.applied.length > 0 && <p>Settings: {report.applied.join(", ")}.</p>}
          {report.projectsUpdated.length > 0 && (
            <p>Projects updated: {report.projectsUpdated.join(", ")}.</p>
          )}
          {report.projectsAdded.length > 0 && (
            <p>Projects added: {report.projectsAdded.join(", ")}.</p>
          )}
          {report.skipped.map((skip) => (
            <p key={skip.what} className="text-muted-foreground">
              Skipped {skip.what}: {skip.reason}
            </p>
          ))}
          <div>
            <Button size="xs" className="mt-1" onClick={() => window.location.reload()}>
              Reload to apply
            </Button>
          </div>
        </div>
      )}
      {error !== undefined && <ErrorNote title="That didn't work" message={error} />}
    </SettingsGroup>
  )
}

const keptBeforeAtom = HumanityClient.query("Memory.export", undefined)

/** What was kept as project memory, which no longer reaches the agents by itself. */
function KeptBefore() {
  const kept = useAtomValue(keptBeforeAtom)
  const markdown = AsyncResult.isSuccess(kept) ? kept.value : null
  if (markdown === null) return null
  return (
    <SettingsGroup title="Project memory">
      <SettingsRows>
        <SettingsRow
          label="Export what you kept"
          detail="New threads no longer get it. Move what you need to each project's AGENTS.md or CLAUDE.md"
        >
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              downloadText(`humanity-memory-${fileStamp(new Date())}.md`, markdown, "text/markdown")
            }
          >
            <Download />
            Export
          </Button>
        </SettingsRow>
      </SettingsRows>
    </SettingsGroup>
  )
}

function Backups() {
  const load = useAtomSet(backupsAtom, { mode: "promiseExit" })
  const backUp = useAtomSet(backUpAtom, { mode: "promiseExit" })
  const restore = useAtomSet(restoreBackupAtom, { mode: "promiseExit" })
  const remove = useAtomSet(deleteBackupAtom, { mode: "promiseExit" })
  const [state, setState] = useState<BackupState>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    let current = true
    void load({ payload: undefined }).then((exit) => {
      if (!current) return
      if (Exit.isSuccess(exit)) setState(exit.value)
      else setError(describeCause(exit.cause))
    })
    return () => {
      current = false
    }
  }, [load])

  const run = async (action: () => Promise<Exit.Exit<BackupState, unknown>>) => {
    setBusy(true)
    setError(undefined)
    const exit = await action()
    setBusy(false)
    if (Exit.isSuccess(exit)) setState(exit.value)
    else setError(describeCause(exit.cause))
  }

  return (
    <SettingsGroup title="Backups">
      <SettingsRows>
        <SettingsRow
          label="Back up now"
          detail="Doesn't include worktrees or accounts. Keeps the last 10"
        >
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void run(() => backUp({ payload: undefined }))}
          >
            {busy ? <Spinner /> : <HardDriveDownload />}
            Back up
          </Button>
        </SettingsRow>
      </SettingsRows>
      {state?.pendingRestore != null && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 bg-warning/10 px-3 py-2 text-xs smooth-12"
        >
          <span className="min-w-0 flex-1">
            The backup {state.pendingRestore} is restored when Humanity starts again. The data as it
            is then is backed up first.
          </span>
          <Button
            variant="ghost"
            size="xs"
            disabled={busy}
            onClick={() => void run(() => restore({ payload: { name: null } }))}
          >
            Cancel
          </Button>
        </div>
      )}
      {state !== undefined && state.backups.length > 0 && (
        <ul className="flex flex-col divide-y text-2sm">
          {state.backups.map((backup) => (
            <li key={backup.name} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1">
                <span className="font-mono text-xs">{backup.name}</span>
                <span className="ml-2 text-xs text-muted-foreground">
                  {formatTimeAgo(backup.createdAt)} · {formatBytes(backup.bytes)}
                </span>
              </span>
              <Button
                variant="ghost"
                size="xs"
                disabled={busy || state.pendingRestore === backup.name}
                onClick={() => void run(() => restore({ payload: { name: backup.name } }))}
              >
                <ArchiveRestore />
                Restore
              </Button>
              <IconButton
                variant="ghost"
                size="icon-xs"
                label={`Delete the backup ${backup.name}`}
                disabled={busy}
                onClick={() => void run(() => remove({ payload: { name: backup.name } }))}
              >
                <Trash2 />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {error !== undefined && <ErrorNote title="That didn't work" message={error} />}
    </SettingsGroup>
  )
}
