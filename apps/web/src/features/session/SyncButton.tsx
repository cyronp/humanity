import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  acceptsMessages,
  type RebaseConflicts,
  type Session,
  type SyncStatus,
  plural,
} from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowDown, ArrowDownUp, ArrowUp, Check, LoaderCircle } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { keys } from "@/lib/rpc"
import { useUiPreferences } from "@/lib/uiPreferences"
import { fetchOriginAtom, syncAtom, syncStatusAtom } from "./atoms.ts"
import { isBusy } from "./state.ts"
import { useAction } from "@/lib/useAction"
import { withSecretsCheck } from "@/features/secrets/secretsPrompt"
import { conflictsIn, SyncConflicts } from "./SyncConflicts.tsx"

const commits = (count: number) => plural(count, "commit")

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

const describeSync = (status: SyncStatus, busy: boolean): string => {
  if (status.branch === null)
    return "This thread is on a detached HEAD, so it has no branch to sync."
  if (status.target === null) {
    return `${status.branch} has no upstream, and origin has no default branch to update it from.`
  }
  const lines: Array<string> = []
  const outgoing = status.pushes ? status.ahead : 0
  if (status.behind === 0 && outgoing === 0) lines.push(`Up to date with ${status.target}.`)
  if (status.behind > 0) lines.push(`${commits(status.behind)} to pull from ${status.target}.`)
  if (outgoing > 0) lines.push(`${commits(outgoing)} to push.`)
  if (status.behind > 0 && status.ahead > 0) {
    lines.push(`This branch's ${commits(status.ahead)} will be replayed on top.`)
  }
  if (status.fetchError !== null) lines.push(`Last fetch failed: ${status.fetchError}`)
  else if (status.fetchedAt !== null) lines.push(`Checked origin at ${clock(status.fetchedAt)}.`)
  if (busy) lines.push("Wait for the agent to finish before syncing.")
  return lines.join(" ")
}

export function SyncButton({ session }: { readonly session: Session }) {
  const result = useAtomValue(syncStatusAtom(session.id))
  const fetchOrigin = useAtomSet(fetchOriginAtom, { mode: "promiseExit" })
  const { run: sync, error, setError, pending } = useAction(syncAtom)
  const [settled, setSettled] = useState(false)
  const [conflicts, setConflicts] = useState<RebaseConflicts>()
  const busy = isBusy(session.status)
  const [{ fetchMinutes }] = useUiPreferences()

  const fetchNow = useCallback(() => {
    void fetchOrigin({
      payload: { sessionId: session.id, fetch: true },
      reactivityKeys: [keys.sync(session.id), keys.publication(session.id)],
    })
  }, [fetchOrigin, session.id])

  useEffect(() => {
    if (fetchMinutes === 0) return
    fetchNow()
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") fetchNow()
    }, fetchMinutes * 60_000)
    const onVisible = () => {
      if (document.visibilityState === "visible") fetchNow()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [fetchNow, fetchMinutes])

  useEffect(() => {
    if (!settled) return
    const timer = window.setTimeout(() => setSettled(false), 2500)
    return () => window.clearTimeout(timer)
  }, [settled])

  if (!AsyncResult.isSuccess(result) || !result.value.hasRemote) return null
  const status = result.value
  const outgoing = status.pushes ? status.ahead : 0
  const unavailable = status.branch === null || status.target === null
  const counted = !pending && !settled && (status.behind > 0 || outgoing > 0)

  const onSync = async () => {
    setSettled(false)
    setConflicts(undefined)
    const exit = await withSecretsCheck((allowSecrets) =>
      sync({
        payload: { sessionId: session.id, ...(allowSecrets ? { allowSecrets } : {}) },
        reactivityKeys: [
          keys.sync(session.id),
          keys.publication(session.id),
          keys.sessionDiff(session.id),
          keys.sessionCommits(session.id),
          keys.git(session.projectId),
        ],
      }),
    )
    setConflicts(conflictsIn(exit))
    if (Exit.isSuccess(exit) && exit.value.pulled === 0 && exit.value.pushed === 0) setSettled(true)
  }

  return (
    <Popover
      open={error !== undefined}
      onOpenChange={(open) => {
        if (!open) {
          setError(undefined)
          setConflicts(undefined)
        }
      }}
    >
      <Tooltip>
        <PopoverAnchor asChild>
          <TooltipTrigger asChild>
            <span className="inline-flex">
              <Button
                variant="ghost"
                size="sm"
                onClick={onSync}
                disabled={busy || pending || unavailable}
                aria-label={pending ? "Syncing with origin" : "Sync with origin"}
                className="min-w-7 gap-1.5 px-1.5 tabular-nums"
              >
                {pending ? (
                  <LoaderCircle className="animate-spin" />
                ) : settled ? (
                  <Check />
                ) : (
                  <ArrowDownUp />
                )}
                <span className="hidden @4xl/git:inline">Sync</span>
                {counted && (
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <span className="flex items-center">
                      {status.behind}
                      <ArrowDown className="size-3" />
                    </span>
                    <span className="flex items-center">
                      {outgoing}
                      <ArrowUp className="size-3" />
                    </span>
                  </span>
                )}
              </Button>
            </span>
          </TooltipTrigger>
        </PopoverAnchor>
        <TooltipContent className="max-w-72">{describeSync(status, busy)}</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-80 p-0">
        {conflicts !== undefined ? (
          <SyncConflicts
            sessionId={session.id}
            conflicts={conflicts}
            canAsk={acceptsMessages(session)}
            onDone={() => {
              setError(undefined)
              setConflicts(undefined)
            }}
          />
        ) : (
          error !== undefined && <ErrorNote title="Sync stopped" message={error} />
        )}
      </PopoverContent>
    </Popover>
  )
}
