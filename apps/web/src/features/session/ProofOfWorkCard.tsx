import { useAtomSet } from "@effect/atom-react"
import {
  type ChatMessage,
  type ProofOfWork,
  type Session,
  type TurnChanges,
  formatDuration,
  plural,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { ChevronRight, ClipboardCheck, RefreshCw, SquareTerminal } from "lucide-react"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { IconButton } from "@/components/IconButton"
import { openSettings } from "@/features/settings/settings"
import { VisualProof } from "@/features/visual/VisualProof"
import { showTerminal } from "@/features/terminal/showTerminal"
import { describeCause } from "@/lib/errors"
import { useTool } from "@/features/workflow/useWorkflow"
import { proofOfWorkAtom } from "./atoms.ts"
import { ProofChecklist, type ProofSources } from "./ProofChecklist.tsx"
import { useCheckSuites, useRunChecks } from "./ChecksButton.tsx"
import { useChecksState } from "./checks.ts"
import { showTurnChanges } from "./panel/diffScope.ts"
import { type CheckEvidence, evidenceLabel, proofRows, verified } from "./proof.ts"

type CompletedTurn = Extract<ChatMessage["content"], { _tag: "result" }>

export function ProofOfWorkCard({
  session,
  turn,
  sources,
  changes,
}: {
  readonly session: Session
  readonly turn: CompletedTurn
  readonly sources: ProofSources
  readonly changes: TurnChanges | undefined
}) {
  const [open, setOpen] = useState(false)
  if (turn.isError && !changes) return null
  return (
    <section className="my-2 min-w-0 rounded-2xl border text-xs" aria-label="Proof of work">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 rounded-2xl px-3 py-2.5 text-left hover:bg-accent"
      >
        <ClipboardCheck className="size-4 shrink-0" />
        <span className="font-medium text-2sm">Proof of work</span>
        <span className="min-w-0 truncate text-muted-foreground">
          {changes && plural(changes.files, "file") + " · "}
          {formatDuration(turn.durationMs)}
        </span>
        <ChevronRight className={cn("ml-auto size-4 shrink-0", open && "rotate-90")} />
      </button>
      {open && <Report session={session} changes={changes} sources={sources} />}
    </section>
  )
}

function Report({
  sources,
  session,
  changes,
}: {
  readonly session: Session
  readonly changes: TurnChanges | undefined
  readonly sources: ProofSources
}) {
  const suites = useCheckSuites(session)
  const visualChecks = useTool("visualChecks")
  const load = useAtomSet(proofOfWorkAtom, { mode: "promiseExit" })
  const runChecks = useRunChecks(session)
  const state = useChecksState(session.id)
  const [proof, setProof] = useState<ProofOfWork>()
  const [error, setError] = useState<string>()
  const [refresh, setRefresh] = useState(0)
  const running = proof?.runs.some((run) => run.state === "running") === true
  const busy = running || state?._tag === "running"
  const canRun = session.status !== "ended" && suites.length > 0

  useEffect(() => {
    let live = true
    let pending = false
    const update = async () => {
      if (pending || document.hidden) return
      pending = true
      const exit = await load({ payload: { sessionId: session.id } })
      pending = false
      if (!live) return
      if (Exit.isFailure(exit)) {
        setProof(undefined)
        setError(describeCause(exit.cause))
      } else {
        setProof(exit.value)
        setError(undefined)
      }
    }
    const reload = () => void update()
    reload()
    const timer = window.setInterval(reload, busy ? 2000 : 15000)
    window.addEventListener("focus", reload)
    return () => {
      live = false
      window.clearInterval(timer)
      window.removeEventListener("focus", reload)
    }
  }, [load, session.id, state, busy, refresh])

  const rows = proof && proofRows(proof, suites)
  const passed = rows?.filter(({ latest }) => latest && verified(latest)).length ?? 0
  const missing = rows?.filter(({ latest }) => !latest).map(({ name }) => name) ?? []
  const outdated =
    rows
      ?.filter(
        ({ latest }) =>
          latest && (latest.suite.definitionChanged || latest.run.freshness === "outdated"),
      )
      .map(({ name }) => name) ?? []
  return (
    <div className="space-y-2 border-t p-3">
      {changes && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            Last turn · +{changes.additions} −{changes.deletions}
          </span>
          <Button
            variant="muted"
            size="xs"
            onClick={() => showTurnChanges(session.id, changes.messageId)}
          >
            Review changes
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!proof && !error && <p role="status">Reading check history…</p>}
      {proof && rows && (
        <>
          <div className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
            <span className="font-medium text-foreground">
              {rows.length
                ? passed + " of " + rows.length + " current checks passed"
                : "No checks configured"}
            </span>
            <span>· Thread as of {new Date(proof.checkedAt).toLocaleTimeString()}</span>
            <IconButton
              label="Refresh proof of work"
              size="icon-xs"
              variant="ghost"
              onClick={() => setRefresh((n) => n + 1)}
            >
              <RefreshCw />
            </IconButton>
          </div>
          {rows.map(({ name, latest, attempts }) => (
            <div key={name} className="flex items-start gap-2">
              <details className="min-w-0 flex-1 rounded-lg bg-muted/50 px-2 py-1.5">
                <summary className="cursor-pointer">
                  <span className="font-mono">{name}</span>
                  <span
                    className={cn(
                      "ml-2",
                      latest && verified(latest)
                        ? "text-success"
                        : latest?.suite.result?.outcome === "failed"
                          ? "text-destructive"
                          : latest
                            ? "text-warning"
                            : "text-muted-foreground",
                    )}
                  >
                    {evidenceLabel(latest)}
                  </span>
                </summary>
                {attempts.length === 0 && (
                  <p className="mt-2">No recorded result in this thread.</p>
                )}
                {attempts.map((attempt) => (
                  <Attempt key={attempt.run.id} attempt={attempt} session={session} />
                ))}
              </details>
              {canRun && (
                <Button
                  size="xs"
                  variant="muted"
                  disabled={busy}
                  onClick={() => void runChecks(name)}
                >
                  {latest ? "Rerun" : "Run"}
                </Button>
              )}
            </div>
          ))}
          {suites.length === 0 && (
            <p className="text-muted-foreground">
              Choose commands to verify changes in this project.
            </p>
          )}
          <ProofChecklist
            session={session}
            sources={sources}
            proof={proof}
            refresh={() => setRefresh((n) => n + 1)}
          />
          {visualChecks && <VisualProof session={session} />}
          {proof.runs.length >= 20 && (
            <p className="text-muted-foreground">
              Showing recent runs and the latest result for each check.
            </p>
          )}
        </>
      )}
      <div className="flex flex-wrap items-center gap-1">
        {canRun && (
          <Button size="xs" disabled={busy} onClick={() => void runChecks()}>
            {busy ? "Running checks…" : "Run all checks"}
          </Button>
        )}
        {canRun && missing.length > 0 && missing.length < suites.length && (
          <Button variant="muted" size="xs" disabled={busy} onClick={() => void runChecks(missing)}>
            Run missing checks
          </Button>
        )}
        {canRun && outdated.length > 0 && (
          <Button
            variant="muted"
            size="xs"
            disabled={busy}
            onClick={() => void runChecks(outdated)}
          >
            Rerun outdated checks
          </Button>
        )}
        <Button
          variant="muted"
          size="xs"
          onClick={() => openSettings("projects", session.projectId)}
        >
          {suites.length ? "Edit checks" : "Set up checks"}
        </Button>
      </div>
    </div>
  )
}

function Attempt({
  attempt,
  session,
}: {
  readonly attempt: CheckEvidence
  readonly session: Session
}) {
  const {
    run,
    suite: { result },
  } = attempt
  const source = { human: "You", auto: "After turn", agent: "Agent" }[run.trigger]
  const terminal = result?.terminalId
  return (
    <div className="mt-2 space-y-1 border-t py-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
        <span>
          {source} · {new Date(run.startedAt).toLocaleString()}
        </span>
        {run.revision && <code title="Base commit">{run.revision.head.slice(0, 8)}</code>}
        <span>{evidenceLabel(attempt)}</span>
        {result?.durationMs != null && <span>{formatDuration(result.durationMs)}</span>}
        {result?.exitCode != null && <span>Exit {result.exitCode}</span>}
        {terminal && (
          <Button variant="muted" size="xs" onClick={() => showTerminal(session.id, terminal)}>
            <SquareTerminal /> Terminal
          </Button>
        )}
      </div>
      {result && <code className="break-all">{result.command}</code>}
      {result?.output && (
        <pre className="max-h-36 overflow-auto rounded-md bg-background p-2 whitespace-pre-wrap break-all">
          {result.output}
        </pre>
      )}
    </div>
  )
}
