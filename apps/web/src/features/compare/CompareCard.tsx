import { useAtomSet } from "@effect/atom-react"
import {
  type CompareRun,
  plural,
  type Project,
  type Session,
  totalTokens,
  type WorkingTreeDiff,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { Exit } from "effect"
import { ChevronRight, CircleCheck } from "lucide-react"
import { type ReactNode, useEffect, useId, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Spinner } from "@/components/ui/spinner"
import { ChangeCount, FileDiffView } from "@/features/diff/FileDiffView"
import { modelDisplayName } from "@/features/providers/models"
import { ProviderIcon, PROVIDERS } from "@/features/providers/ProviderIcon"
import { useProviderModels } from "@/features/providers/useProviderModels"
import { compareGroupAtom, endSessionAtom, renameSessionAtom } from "@/features/session/atoms"
import { ThreadStatus } from "@/features/session/ThreadStatus"
import { formatCost, formatCount, formatSpan } from "@/features/usage/usage"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import {
  compareCardId,
  flippedTo,
  flipTo,
  runChanges,
  storeComparison,
  useComparison,
  useCompareView,
} from "./compare.ts"
import { runsTitle } from "./runs.ts"
import { useGroupRuns } from "./useRuns.ts"

const REFRESH_MS = 4000

const isWorking = (run: Session): boolean =>
  run.status === "running" || run.status === "waiting_for_human"

const useRunName = (): ((run: Session) => string) => {
  const { models } = useProviderModels()
  return (run) => {
    const name = modelDisplayName(models[run.provider], run.model)
    return name === "Default" ? PROVIDERS[run.provider].name : name
  }
}

/** Keeps the card where it was on the screen when you go from one run to another. */
const useHeldPlace = (sessionId: string) => {
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    const flip = flippedTo(sessionId)
    if (flip === undefined) return
    const frame = requestAnimationFrame(() => {
      const viewport = card.current?.closest("[data-slot=message-scroller-viewport]")
      const top = card.current?.getBoundingClientRect().top
      if (top !== undefined) viewport?.scrollBy({ top: top - flip.top, behavior: "instant" })
      flipTo(undefined)
    })
    return () => cancelAnimationFrame(frame)
  }, [sessionId])
  return card
}

/** The runs of one prompt, under that prompt. Pick one to read it; keep one to end the others. */
export function CompareCard({
  session,
  groupId,
  project,
}: {
  readonly session: Session
  readonly groupId: string
  readonly project: Project
}) {
  const runs = useGroupRuns(groupId)
  const comparison = useComparison(groupId)
  const load = useAtomSet(compareGroupAtom, { mode: "promiseExit" })
  const [error, setError] = useState<string>()
  const [asking, setAsking] = useState(false)
  const { view, change } = useCompareView(groupId)
  const navigate = useNavigate()
  const nameOf = useRunName()
  const card = useHeldPlace(session.id)
  const listId = useId()

  const working = runs.some(isWorking)
  const statuses = runs.map((run) => run.status).join()
  useEffect(() => {
    let current = true
    const refresh = () =>
      void load({ payload: { groupId } }).then((exit) => {
        if (!current) return
        setError(Exit.isFailure(exit) ? describeCause(exit.cause) : undefined)
        if (Exit.isSuccess(exit)) storeComparison(exit.value)
      })
    refresh()
    const timer = working ? setInterval(refresh, REFRESH_MS) : undefined
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [groupId, load, statuses, working])

  if (runs.length < 2) return null
  const open = runs.filter((run) => run.status !== "ended")
  const decided = open.length < 2
  const figures = new Map(comparison?.runs.map((run) => [run.session.id as string, run]))

  const pick = (run: Session) => {
    if (run.id === session.id) return
    const top = card.current?.getBoundingClientRect().top
    if (top !== undefined) flipTo({ to: run.id, top })
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId: run.projectId, sessionId: run.id },
      replace: true,
    })
  }

  if (decided && view.unfolded !== true) {
    const [kept] = open
    return (
      <section
        id={compareCardId(session.id)}
        ref={card}
        aria-label="Compared runs"
        className="flex"
      >
        <Button
          variant="muted"
          size="sm"
          className="-ml-2.75 min-w-0 font-normal"
          aria-expanded={false}
          onClick={() => change({ unfolded: true })}
        >
          <CircleCheck />
          <span className="truncate">
            {kept === undefined
              ? `${plural(runs.length, "run")}, all ended`
              : `Kept ${nameOf(kept)} out of ${plural(runs.length, "run")}`}
          </span>
          <ChevronRight />
        </Button>
      </section>
    )
  }

  return (
    <section
      id={compareCardId(session.id)}
      ref={card}
      aria-label="Compared runs"
      className="tray flex flex-col border p-1 smooth-20"
    >
      <div className="flex min-h-9 items-center pr-1 pl-3.75">
        <h2 id={listId} className="min-w-0 flex-1 truncate text-2sm font-medium">
          Same prompt, {plural(runs.length, "model")}
        </h2>
        {decided && (
          <Button
            variant="muted"
            size="sm"
            className="h-7 rounded-full"
            aria-expanded
            onClick={() => change({ unfolded: false })}
          >
            Hide
          </Button>
        )}
      </div>
      <ul aria-labelledby={listId} className="well flex flex-col p-1 smooth-16">
        {runs.map((run) => (
          <li key={run.id}>
            <RunRow
              run={run}
              name={nameOf(run)}
              figures={figures.get(run.id)}
              picked={run.id === session.id}
              onPick={() => pick(run)}
            />
          </li>
        ))}
      </ul>
      {!decided && session.status !== "ended" && (
        <KeepFooter
          key={session.id}
          kept={session}
          name={nameOf(session)}
          runs={runs}
          onEnd={project.settings.worktreeOnEnd}
          asking={asking}
          onAsk={setAsking}
        />
      )}
      {error !== undefined && (
        <p role="alert" className="px-3.75 pt-1.5 pb-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}

function RunRow({
  run,
  name,
  figures,
  picked,
  onPick,
}: {
  readonly run: Session
  readonly name: string
  readonly figures: CompareRun | undefined
  readonly picked: boolean
  readonly onPick: () => void
}) {
  const changes = figures === undefined ? undefined : runChanges(figures)
  return (
    <button
      type="button"
      aria-pressed={picked}
      onClick={onPick}
      className={cn(
        "flex min-h-12 w-full items-center gap-3 px-2.5 text-left outline-none smooth-12 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
        picked && "bg-accent",
      )}
    >
      <ProviderIcon provider={run.provider} className="size-4 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className="truncate text-xs text-muted-foreground">{noteOf(run, figures)}</span>
      </span>
      {run.status !== "running" && changes !== undefined && (
        <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          <span>{plural(changes.files, "file")}</span>
          {changes.files > 0 && <ChangeCount added={changes.added} removed={changes.removed} />}
        </span>
      )}
      {run.status !== "idle" && run.status !== "ended" && (
        <ThreadStatus status={run.status} iconOnly />
      )}
      {run.unreadAt != null && !picked && (
        <span className="size-1.5 shrink-0 rounded-full bg-foreground" title="Unread">
          <span className="sr-only">Unread</span>
        </span>
      )}
    </button>
  )
}

const STATUS_NOTE: Partial<Record<Session["status"], string>> = {
  waiting_for_human: "Needs input",
  error: "Stopped with an error",
  interrupted: "Interrupted",
  ended: "Ended",
}

const noteOf = (run: Session, figures: CompareRun | undefined): string => {
  const spent =
    figures === undefined || figures.workingMs === 0 ? undefined : formatSpan(figures.workingMs)
  if (run.status === "running") return spent === undefined ? "Working" : `Working for ${spent}`
  const status = STATUS_NOTE[run.status]
  if (figures === undefined) return status ?? ""
  const tokens = totalTokens(figures.amount)
  const price =
    formatCost(figures.amount) ?? (tokens === 0 ? undefined : `${formatCount(tokens)} tokens`)
  return [status, spent, price].filter((part) => part !== undefined).join(" · ")
}

function KeepFooter({
  kept,
  name,
  runs,
  onEnd,
  asking,
  onAsk,
}: {
  readonly kept: Session
  readonly name: string
  readonly runs: ReadonlyArray<Session>
  readonly onEnd: "ask" | "keep" | "remove"
  readonly asking: boolean
  readonly onAsk: (asking: boolean) => void
}) {
  const end = useAtomSet(endSessionAtom, { mode: "promiseExit" })
  const rename = useAtomSet(renameSessionAtom, { mode: "promiseExit" })
  const checkboxId = useId()
  const [removeChoice, setRemoveChoice] = useState<boolean>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const others = runs.filter((run) => run.id !== kept.id && run.status !== "ended")
  const isolated = others.some((run) => run.inWorktree)
  const remove = removeChoice ?? onEnd === "remove"
  const finished = runs.filter((run) => !isWorking(run)).length

  const keep = async () => {
    setPending(true)
    setError(undefined)
    for (const run of others) {
      const exit = await end({
        payload: { sessionId: run.id, removeWorktree: run.inWorktree && remove },
        reactivityKeys: [keys.sessions(run.projectId)],
      })
      if (Exit.isFailure(exit)) {
        setPending(false)
        setError(describeCause(exit.cause))
        return
      }
    }
    const title = runsTitle(runs)
    if (title !== kept.title) await rename({ payload: { sessionId: kept.id, title } })
    setPending(false)
    onAsk(false)
  }

  if (!asking) {
    return (
      <Footer>
        <span className="min-w-0 flex-1 truncate pl-3.75 text-xs text-muted-foreground">
          {finished < runs.length
            ? `${finished} of ${runs.length} finished`
            : `Messages go to ${name}`}
        </span>
        <Button
          size="sm"
          className="h-8 min-w-0 rounded-full px-3"
          disabled={isWorking(kept)}
          onClick={() => onAsk(true)}
        >
          <span className="truncate">Keep {name}</span>
        </Button>
      </Footer>
    )
  }
  return (
    <>
      <p className="px-3.75 pt-2.5 pb-1 text-2sm">
        Keep {name}?{" "}
        {others.length === 1
          ? "The other run stops. Its branch stays."
          : `The other ${others.length} runs stop. Their branches stay.`}
        {isolated && remove && " Changes they did not commit are lost."}
      </p>
      {error !== undefined && (
        <p role="alert" className="px-3.75 pb-1 text-xs text-destructive">
          {error}
        </p>
      )}
      <Footer>
        <span className="flex min-w-0 flex-1 items-center gap-2 pl-3.75">
          {isolated && onEnd !== "keep" && (
            <>
              <Checkbox
                id={checkboxId}
                checked={remove}
                onCheckedChange={(checked) => setRemoveChoice(checked === true)}
              />
              <Label
                htmlFor={checkboxId}
                className="min-w-0 text-xs font-normal text-muted-foreground"
                title="With any uncommitted changes in them"
              >
                {others.length === 1 ? "Delete its worktree too" : "Delete their worktrees too"}
              </Label>
            </>
          )}
        </span>
        <Button
          variant="muted"
          size="sm"
          className="h-8 rounded-full px-3"
          disabled={pending}
          onClick={() => onAsk(false)}
        >
          Cancel
        </Button>
        <Button
          size="sm"
          className="h-8 rounded-full px-3"
          disabled={pending}
          onClick={() => void keep()}
        >
          {pending && <Spinner />}
          Keep it
        </Button>
      </Footer>
    </>
  )
}

function Footer({ children }: { readonly children: ReactNode }) {
  return <div className="flex items-center gap-1 pt-1">{children}</div>
}

/** What the run you are reading changed. An open file stays open in the next run. */
export function RunFiles({
  session,
  groupId,
}: {
  readonly session: Session
  readonly groupId: string
}) {
  const runs = useGroupRuns(groupId)
  const comparison = useComparison(groupId)
  const diff = comparison?.runs.find((run) => run.session.id === session.id)?.diff ?? null
  const undecided = runs.filter((run) => run.status !== "ended").length > 1
  if (!undecided || isWorking(session) || diff === null || diff.files.length === 0) return null
  return <ChangedFiles diff={diff} groupId={groupId} root={session.worktreePath} />
}

function ChangedFiles({
  diff,
  groupId,
  root,
}: {
  readonly diff: WorkingTreeDiff
  readonly groupId: string
  readonly root: string
}) {
  const { view, change } = useCompareView(groupId)
  return (
    <section aria-label="Changed files" className="tray flex flex-col border p-1 smooth-20">
      <h2 className="flex min-h-9 items-center px-3.75 text-2sm font-medium">
        {plural(diff.files.length, "file")} changed
      </h2>
      <div className="well flex flex-col p-1 smooth-16">
        {diff.files.map((file) => (
          <FileDiffView
            key={file.filePath}
            file={file}
            flat
            editorRoot={root}
            open={view.file === file.filePath}
            onOpenChange={(open) => change({ file: open ? file.filePath : undefined })}
          />
        ))}
      </div>
    </section>
  )
}
