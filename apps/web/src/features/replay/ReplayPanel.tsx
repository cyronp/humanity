import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  type BreakReport,
  type Investigation,
  plural,
  REPLAY_KIND_LABELS,
  REPLAY_KINDS,
  type ReplayEntry,
  type ReplayKind,
  type ReplayPage,
  type ReplayRevision,
  type RevisionCheck,
  type RevisionComparison,
  type Session,
  type SessionId,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult, Atom } from "effect/reactivity"
import { GitFork, RotateCcw, SearchCheck, Square } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { Choice } from "@/components/Choice"
import { InlineError } from "@/components/InlineError"
import { Pills } from "@/components/Pills"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { FileDiffView } from "@/features/diff/FileDiffView"
import { GuestHeader, PaneWell } from "@/features/session/panel/Pane"
import { forkAtom } from "@/features/session/atoms"
import { showTerminal } from "@/features/terminal/showTerminal"
import { visualPanel } from "@/features/visual/atoms"
import { describeCause } from "@/lib/errors"
import { registry } from "@/lib/registry"
import { HumanityClient, keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { whenOf } from "@/lib/when"
import { useTool } from "@/features/workflow/useWorkflow"
import { replayPanel } from "./atoms.ts"
import { breakSummary, joinPages, outcomeName, revisionName } from "./replay.ts"

const timelineAtom = HumanityClient.mutation("Replay.timeline")
const revisionsAtom = Atom.family((sessionId: SessionId) =>
  HumanityClient.query(
    "Replay.revisions",
    { sessionId },
    { reactivityKeys: [keys.replay(sessionId)] },
  ),
)
const breaksAtom = Atom.family((sessionId: SessionId) =>
  HumanityClient.query(
    "Replay.breaks",
    { sessionId },
    { reactivityKeys: [keys.replay(sessionId)] },
  ),
)
const compareAtom = HumanityClient.mutation("Replay.compare")
const investigateAtom = HumanityClient.mutation("Replay.investigate")
const cancelAtom = HumanityClient.mutation("Replay.cancel")

type View = "timeline" | "states" | "breaks"

const VIEWS: ReadonlyArray<{ readonly value: View; readonly label: string }> = [
  { value: "timeline", label: "Timeline" },
  { value: "states", label: "Compare states" },
  { value: "breaks", label: "What broke it" },
]

/** What was recorded in a thread, next to the thread itself. Reading it changes nothing. */
function ReplayPanel({
  session,
  activity,
  visible,
  onClose,
  onLeave,
}: {
  readonly session: Session
  /** Goes up as the agent works. */
  readonly activity: number
  readonly visible: boolean
  readonly onClose: () => void
  readonly onLeave: (() => void) | undefined
}) {
  const { request, at } = replayPanel.use(session.id)
  return (
    <Thread
      key={at}
      session={session}
      entryId={request?.entryId}
      moment={useMoment(`${activity} ${session.status}`, visible)}
      onClose={onClose}
      leave={onLeave ?? ignoreLeave}
    />
  )
}

const ignoreLeave = () => undefined

const SETTLE_MS = 800

/** The last moment to read again for. It waits for a pause, and for the panel to be on screen. */
const useMoment = (moment: string, visible: boolean): string => {
  const [settled, setSettled] = useState(moment)
  useEffect(() => {
    if (!visible) return
    const timer = setTimeout(() => setSettled(moment), SETTLE_MS)
    return () => clearTimeout(timer)
  }, [moment, visible])
  return settled
}

function Thread({
  session,
  entryId,
  moment,
  onClose,
  leave,
}: {
  readonly session: Session
  readonly entryId: string | undefined
  readonly moment: string
  readonly onClose: () => void
  readonly leave: () => void
}) {
  const [view, setView] = useState<View>("timeline")
  const [states, setStates] = useState<{ readonly from?: string; readonly to?: string }>({})
  useEffect(() => {
    registry.refresh(revisionsAtom(session.id))
    registry.refresh(breaksAtom(session.id))
  }, [session.id, moment])
  const compare = (from: string | undefined, to: string | undefined) => {
    setStates({ ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) })
    setView("states")
  }
  return (
    <>
      <GuestHeader name="Replay" onClose={onClose}>
        <Pills label="View" value={view} onChange={setView} options={VIEWS} />
      </GuestHeader>
      <PaneWell>
        {view === "timeline" ? (
          <Timeline
            session={session}
            first={entryId}
            moment={moment}
            leave={leave}
            onCompare={compare}
          />
        ) : view === "states" ? (
          <States session={session} initial={states} leave={leave} />
        ) : (
          <Breaks session={session} onCompare={compare} />
        )}
      </PaneWell>
    </>
  )
}

const TONE: Readonly<Record<ReplayEntry["tone"], string>> = {
  neutral: "bg-muted-foreground/50",
  good: "bg-success",
  bad: "bg-destructive",
  warning: "bg-warning",
}

function Timeline({
  session,
  first,
  moment,
  leave,
  onCompare,
}: {
  readonly session: Session
  readonly first: string | undefined
  readonly moment: string
  readonly leave: () => void
  readonly onCompare: (from: string | undefined, to: string | undefined) => void
}) {
  const visualChecks = useTool("visualChecks")
  const load = useAtomSet(timelineAtom, { mode: "promiseExit" })
  const navigate = useNavigate()
  const [kinds, setKinds] = useState<ReadonlyArray<ReplayKind>>([])
  const [page, setPage] = useState<ReplayPage>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()

  const read = useCallback(
    (before: string | undefined) =>
      load({
        payload: {
          sessionId: session.id,
          ...(before === undefined ? {} : { before }),
          ...(kinds.length === 0 ? {} : { kinds }),
        },
      }),
    [load, session.id, kinds],
  )
  useEffect(() => {
    let current = true
    void read(undefined).then((exit) => {
      if (!current) return
      if (Exit.isFailure(exit)) return setError(describeCause(exit.cause))
      setError(undefined)
      setPage((known) => joinPages(known, exit.value))
    })
    return () => {
      current = false
    }
  }, [read, moment])

  // Opens at the entry that was asked for, or at what happened last. After that it stays put.
  const list = useRef<HTMLOListElement>(null)
  const placed = useRef(false)
  useEffect(() => {
    if (page === undefined || placed.current) return
    placed.current = true
    const entries = [...(list.current?.children ?? [])]
    const asked = entries[page.entries.findIndex((entry) => entry.id === first)]
    if (asked === undefined) entries.at(-1)?.scrollIntoView({ block: "end" })
    else asked.scrollIntoView({ block: "center" })
  }, [page, first])

  const earlier = async () => {
    if (page?.before == null) return
    setLoading(true)
    const exit = await read(page.before)
    setLoading(false)
    if (Exit.isFailure(exit)) return setError(describeCause(exit.cause))
    setPage({ ...exit.value, entries: [...exit.value.entries, ...page.entries] })
  }

  const goTo = (message: string) => {
    leave()
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId: session.projectId, sessionId: session.id },
      search: { message },
    })
  }

  return (
    <>
      <div role="group" aria-label="Show only" className="flex flex-wrap gap-0.5 p-1.5">
        {REPLAY_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={kinds.includes(kind)}
            onClick={() => {
              setPage(undefined)
              placed.current = false
              setKinds((current) =>
                current.includes(kind)
                  ? current.filter((each) => each !== kind)
                  : [...current, kind],
              )
            }}
            className={cn(
              "rounded-full px-2 py-0.5 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              kinds.includes(kind) && "bg-foreground/10 text-foreground",
            )}
          >
            {REPLAY_KIND_LABELS[kind]}
          </button>
        ))}
      </div>
      {error !== undefined && <InlineError className="px-3 pb-2">{error}</InlineError>}
      <ScrollArea
        className="min-h-0 flex-1 border-t border-(--frame)"
        viewportClassName="px-3.5 py-2"
      >
        {page === undefined ? (
          error === undefined && <Spinner />
        ) : page.entries.length === 0 ? (
          <p className="py-10 text-center text-2sm text-muted-foreground">
            {kinds.length === 0 ? "Nothing was recorded yet." : "Nothing of that kind."}
          </p>
        ) : (
          <>
            {page.restorable === 0 && (
              <p className="pb-2 text-xs text-muted-foreground">
                No state of the files was kept for this thread, so it can be read and not compared
                or restored.
              </p>
            )}
            {page.before !== null && (
              <Button size="xs" variant="muted" disabled={loading} onClick={() => void earlier()}>
                {loading && <Spinner />}
                Show earlier, {page.total - page.entries.length} more
              </Button>
            )}
            <ol ref={list}>
              {page.entries.map((entry) => (
                <li
                  key={entry.id}
                  className={cn(
                    "group flex gap-3 rounded-lg px-1.5 py-1.5",
                    entry.id === first && "bg-accent",
                  )}
                >
                  <span className="flex shrink-0 items-start gap-2 pt-0.5 text-xs text-muted-foreground tabular-nums">
                    <time dateTime={entry.at}>{whenOf(entry.at, new Date())}</time>
                    <span className={cn("mt-1 size-2 rounded-full", TONE[entry.tone])} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-2sm wrap-anywhere">
                      <span className="sr-only">{REPLAY_KIND_LABELS[entry.kind]}: </span>
                      {entry.title}
                    </p>
                    {entry.detail !== null && (
                      <p className="line-clamp-3 text-xs wrap-anywhere text-muted-foreground">
                        {entry.detail}
                      </p>
                    )}
                    <div className="-ml-2 flex flex-wrap gap-1 empty:hidden">
                      {entry.messageId !== null && (
                        <Button
                          size="xs"
                          variant="muted"
                          onClick={() => goTo(entry.messageId ?? "")}
                        >
                          Show in the thread
                        </Button>
                      )}
                      {entry.terminalId !== null && (
                        <Button
                          size="xs"
                          variant="muted"
                          onClick={() => {
                            leave()
                            showTerminal(session.id, entry.terminalId ?? "")
                          }}
                        >
                          Its terminal
                        </Button>
                      )}
                      {visualChecks && entry.captureId !== null && (
                        <Button
                          size="xs"
                          variant="muted"
                          onClick={() =>
                            visualPanel.show({ sessionId: session.id }, { beside: true })
                          }
                        >
                          Its picture
                        </Button>
                      )}
                      {entry.revisionId !== null && (
                        <Button
                          size="xs"
                          variant="muted"
                          onClick={() => onCompare(entry.revisionId ?? undefined, undefined)}
                        >
                          Compare from here
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </ScrollArea>
    </>
  )
}

function ForkButton({
  session,
  revision,
  label = "New thread from here",
}: {
  readonly label?: string
  readonly session: Session
  readonly revision: ReplayRevision
}) {
  const fork = useAction(forkAtom)
  const navigate = useNavigate()
  if (!revision.available || (revision.forkMessageId === null && !revision.latest)) return null
  return (
    <>
      <Button
        size="xs"
        variant="outline"
        disabled={fork.pending}
        title="Opens another thread with these files. This one stays as it is."
        onClick={() =>
          void fork
            .run({
              payload: {
                sessionId: session.id,
                ...(revision.forkMessageId === null ? {} : { messageId: revision.forkMessageId }),
              },
              reactivityKeys: [keys.sessions(session.projectId)],
            })
            .then((exit) => {
              if (Exit.isFailure(exit)) return
              void navigate({
                to: "/projects/$projectId/sessions/$sessionId",
                params: { projectId: exit.value.projectId, sessionId: exit.value.id },
              })
            })
        }
      >
        {fork.pending ? <Spinner /> : <GitFork />}
        {label}
      </Button>
      {fork.error !== undefined && <InlineError>{fork.error}</InlineError>}
    </>
  )
}

function States({
  session,
  initial,
  leave,
}: {
  readonly session: Session
  readonly initial: { readonly from?: string; readonly to?: string }
  readonly leave: () => void
}) {
  const result = useAtomValue(revisionsAtom(session.id))
  return (
    <AsyncView result={result} errorTitle="Could not read the states of the files">
      {(revisions) =>
        revisions.length < 2 ? (
          <p className="px-4 py-10 text-center text-2sm text-pretty text-muted-foreground">
            Fewer than two states of the files were kept, so there is nothing to compare. Humanity
            keeps one before each message and after each turn.
          </p>
        ) : (
          <Comparison session={session} revisions={revisions} initial={initial} leave={leave} />
        )
      }
    </AsyncView>
  )
}

function Comparison({
  session,
  revisions,
  initial,
  leave,
}: {
  readonly session: Session
  readonly revisions: ReadonlyArray<ReplayRevision>
  readonly initial: { readonly from?: string; readonly to?: string }
  readonly leave: () => void
}) {
  const known = (id: string | undefined) => revisions.find((each) => each.id === id)?.id
  const [from, setFrom] = useState(known(initial.from) ?? revisions[0]!.id)
  const [to, setTo] = useState(known(initial.to) ?? revisions.at(-1)!.id)
  const load = useAtomSet(compareAtom, { mode: "promiseExit" })
  const [loaded, setLoaded] = useState<{
    readonly key: string
    readonly value?: RevisionComparison
    readonly error?: string
  }>()
  const key = `${from}|${to}`
  useEffect(() => {
    let current = true
    void load({ payload: { sessionId: session.id, from, to } }).then((exit) => {
      if (!current) return
      setLoaded(
        Exit.isSuccess(exit)
          ? { key: `${from}|${to}`, value: exit.value }
          : { key: `${from}|${to}`, error: describeCause(exit.cause) },
      )
    })
    return () => {
      current = false
    }
  }, [load, session.id, from, to])
  const options = revisions.map((revision) => ({
    value: revision.id,
    label: `${revisionName(revision)}${revision.available ? "" : " (gone)"}`,
  }))
  const shown = loaded?.key === key ? loaded : undefined
  const side = (label: string, id: string, change: (id: string) => void) => {
    const revision = revisions.find((each) => each.id === id)
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <Choice
          label={label}
          className="w-full min-w-0"
          value={id}
          options={options}
          onChange={change}
        />
        {revision !== undefined && (
          <>
            <Checks checks={revision.checks} />
            <span className="flex flex-wrap gap-1">
              <ForkButton session={session} revision={revision} />
              {revision.forkMessageId !== null && !revision.latest && (
                <RewindLink session={session} message={revision.forkMessageId} leave={leave} />
              )}
            </span>
          </>
        )}
      </div>
    )
  }
  return (
    <>
      <div className="grid gap-3 p-2 @sm/tools:grid-cols-2">
        {side("From", from, setFrom)}
        {side("To", to, setTo)}
      </div>
      <ScrollArea className="min-h-0 flex-1 border-t border-(--frame)" viewportClassName="p-2">
        {shown === undefined ? (
          <Spinner />
        ) : shown.value === undefined ? (
          <InlineError>{shown.error}</InlineError>
        ) : shown.value.gap !== null ? (
          <p className="py-10 text-center text-2sm text-muted-foreground">{shown.value.gap}</p>
        ) : shown.value.files.length === 0 ? (
          <p className="py-10 text-center text-2sm text-muted-foreground">
            The files are the same in both.
          </p>
        ) : (
          shown.value.files.map((file) => <FileDiffView key={file.filePath} file={file} />)
        )}
      </ScrollArea>
    </>
  )
}

/** Rewinding asks in the thread itself, where what goes away is shown. */
function RewindLink({
  session,
  message,
  leave,
}: {
  readonly session: Session
  readonly message: string
  readonly leave: () => void
}) {
  const navigate = useNavigate()
  return (
    <Button
      size="xs"
      variant="muted"
      title="Opens the message in the thread, where you can rewind to before it"
      onClick={() => {
        leave()
        void navigate({
          to: "/projects/$projectId/sessions/$sessionId",
          params: { projectId: session.projectId, sessionId: session.id },
          search: { message },
        })
      }}
    >
      <RotateCcw />
      Rewind from the thread
    </Button>
  )
}

function Checks({ checks }: { readonly checks: ReadonlyArray<RevisionCheck> }) {
  if (checks.length === 0) {
    return <p className="text-xs text-muted-foreground">No check ran on these files.</p>
  }
  return (
    <ul className="flex flex-wrap gap-x-3 text-xs">
      {checks.map((check) => (
        <li key={`${check.runId}:${check.suite}`}>
          <span className="font-mono">{check.suite}</span> <Outcome outcome={check.outcome} />
        </li>
      ))}
    </ul>
  )
}

function Outcome({ outcome }: { readonly outcome: RevisionCheck["outcome"] | null }) {
  return (
    <span
      className={
        outcome === "passed"
          ? "text-success"
          : outcome === "failed"
            ? "text-destructive"
            : "text-warning"
      }
    >
      {outcomeName(outcome)}
    </span>
  )
}

const POLL_MS = 2_000

function Breaks({
  session,
  onCompare,
}: {
  readonly session: Session
  readonly onCompare: (from: string | undefined, to: string | undefined) => void
}) {
  const atom = breaksAtom(session.id)
  const result = useAtomValue(atom)
  const revisions = useAtomValue(revisionsAtom(session.id))
  const running =
    AsyncResult.isSuccess(result) &&
    result.value.some((report) => report.investigation?.state === "running")
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => registry.refresh(atom), POLL_MS)
    return () => clearInterval(timer)
  }, [running, atom])
  const list = AsyncResult.isSuccess(revisions) ? revisions.value : []
  return (
    <AsyncView result={result} errorTitle="Could not read the checks">
      {(reports) => (
        <ScrollArea className="min-h-0 flex-1" viewportClassName="px-3.5 py-1">
          {reports.length === 0 ? (
            <p className="py-10 text-center text-2sm text-muted-foreground">
              No check has run in this thread. Set one up in the project&apos;s settings.
            </p>
          ) : (
            <ul className="divide-y divide-border/50">
              {reports.map((report) => (
                <BreakRow
                  key={report.suite}
                  session={session}
                  report={report}
                  revisions={list}
                  busy={running}
                  onCompare={onCompare}
                />
              ))}
            </ul>
          )}
        </ScrollArea>
      )}
    </AsyncView>
  )
}

function BreakRow({
  session,
  report,
  revisions,
  busy,
  onCompare,
}: {
  readonly session: Session
  readonly report: BreakReport
  readonly revisions: ReadonlyArray<ReplayRevision>
  readonly busy: boolean
  readonly onCompare: (from: string | undefined, to: string | undefined) => void
}) {
  const investigate = useAction(investigateAtom)
  const cancel = useAction(cancelAtom)
  const reactivityKeys = [keys.replay(session.id)]
  const { interval, investigation, suite } = report
  const found =
    investigation !== null && investigation.lastPass !== null && investigation.firstFail !== null
      ? { lastPass: investigation.lastPass, firstFail: investigation.firstFail }
      : interval._tag === "Interval"
        ? interval
        : undefined
  const active = investigation?.state === "running"
  const canSearch = interval._tag === "Interval" && report.approved && !busy
  return (
    <li className="flex flex-col gap-1.5 py-3 text-2sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate font-mono">{suite}</h3>
        {active ? (
          <Button
            size="xs"
            variant="outline"
            disabled={cancel.pending}
            onClick={() =>
              void cancel.run({ payload: { investigationId: investigation.id }, reactivityKeys })
            }
          >
            <Square />
            Stop
          </Button>
        ) : (
          interval._tag === "Interval" && (
            <Button
              size="xs"
              variant="outline"
              disabled={!canSearch || investigate.pending}
              onClick={() =>
                void investigate.run({ payload: { sessionId: session.id, suite }, reactivityKeys })
              }
            >
              <SearchCheck />
              {investigation === null ? "Find the turn" : "Look again"}
            </Button>
          )
        )}
      </div>
      <p>{breakSummary(report, revisions)}</p>
      {interval._tag === "Interval" && !report.approved && (
        <p className="text-xs text-muted-foreground">
          Its command is not one you approved for this project, so it is not run again here.
        </p>
      )}
      {interval._tag === "Interval" && report.approved && !active && (
        <p className="text-xs text-muted-foreground">
          Runs the check on kept states of the files, in a folder of its own. Your work stays as it
          is.
        </p>
      )}
      {investigation !== null && <Probes investigation={investigation} revisions={revisions} />}
      {found !== undefined && (
        <span className="-ml-2 flex flex-wrap gap-1">
          <Button
            size="xs"
            variant="muted"
            onClick={() => onCompare(found.lastPass, found.firstFail)}
          >
            See what changed between them
          </Button>
          {revisions
            .filter((revision) => revision.id === found.lastPass)
            .map((revision) => (
              <ForkButton
                key={revision.id}
                session={session}
                revision={revision}
                label="New thread from the last pass"
              />
            ))}
        </span>
      )}
      {(investigate.error ?? cancel.error) !== undefined && (
        <InlineError>{investigate.error ?? cancel.error}</InlineError>
      )}
    </li>
  )
}

function Probes({
  investigation,
  revisions,
}: {
  readonly investigation: Investigation
  readonly revisions: ReadonlyArray<ReplayRevision>
}): ReactNode {
  const { state, probes, note } = investigation
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
      <p role="status" className="flex items-center gap-1.5">
        {state === "running" && <Spinner />}
        {state === "running"
          ? `Running it on kept states, ${plural(probes.length, "run")} so far.`
          : state === "cancelled"
            ? "You stopped the search."
            : state === "interrupted"
              ? "Humanity closed during the search."
              : (note ?? `Ran it on ${plural(probes.length, "state")}.`)}
      </p>
      {probes.map((probe) => {
        const revision = revisions.find((each) => each.id === probe.revisionId)
        return (
          <details key={`${probe.revisionId}:${probe.at}`}>
            <summary className="cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {revision === undefined ? "A state" : revisionName(revision)}:{" "}
              <Outcome outcome={probe.outcome} />
            </summary>
            <pre className="max-h-48 overflow-auto rounded-md bg-background p-2 font-mono whitespace-pre-wrap wrap-anywhere">
              {probe.error ?? (probe.result?.output || "It printed nothing.")}
            </pre>
          </details>
        )
      })}
    </div>
  )
}

export default ReplayPanel
