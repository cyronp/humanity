import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  DECISION_MAKER_LABELS,
  type DecisionRecord,
  decisionsToCsv,
  type ProjectId,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Download, RefreshCw } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Pills } from "@/components/Pills"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { threadProjectsAtom } from "@/features/projects/atoms"
import { downloadText, fileStamp } from "@/lib/download"
import { describeCause } from "@/lib/errors"
import {
  DECISIONS_PAGE,
  decisionHistoryAtom,
  showDecisionsOf,
  useDecisionsScope,
} from "@/features/decisions/decisions"
import { byDay } from "@/features/decisions/days"
import { ArchitectureDecisions } from "@/features/memory/ArchitectureDecisions"
import { EVERY_PROJECT } from "@/features/memory/atoms"
import { useTool } from "@/features/workflow/useWorkflow"
import { closeSettings } from "./settings.ts"
import { SettingsFrame, SettingsScroll } from "./SettingsLayout.tsx"

const ALL = "all"

const AUTONOMY_LABELS: Readonly<Record<DecisionRecord["autonomy"], string>> = {
  plan: "Plan first",
  ask: "Ask me",
  accept_edits: "Accept edits",
  auto: "Auto mode",
}

type Page =
  | { readonly records: ReadonlyArray<DecisionRecord>; readonly more: boolean }
  | { readonly error: string }

type View = "permissions" | "architecture"

/** What agents were allowed to do, and what the human decided about the code: never mixed. */
export function DecisionsSettings() {
  const { projectId, view: opened } = useDecisionsScope()
  const [chosen, setChosen] = useState<View>()
  const keepsDecisions = useTool("memory")
  const view = keepsDecisions ? (chosen ?? opened ?? "permissions") : "permissions"
  const views = keepsDecisions && (
    <Pills
      label="Kind of decision"
      value={view}
      onChange={setChosen}
      options={[
        { value: "permissions", label: "Permissions" },
        { value: "architecture", label: "Architecture" },
      ]}
    />
  )
  if (view === "permissions") return <PermissionDecisions views={views} />
  return (
    <SettingsFrame id="settings-decisions" title="Decisions" item={views}>
      <SettingsScroll>
        <ArchitectureDecisions
          scope={projectId ?? EVERY_PROJECT}
          onScopeChange={(scope) =>
            showDecisionsOf(scope === EVERY_PROJECT ? {} : { projectId: scope as ProjectId })
          }
        />
      </SettingsScroll>
    </SettingsFrame>
  )
}

function PermissionDecisions({ views }: { readonly views: ReactNode }) {
  const { projectId, sessionId } = useDecisionsScope()
  const load = useAtomSet(decisionHistoryAtom, { mode: "promiseExit" })
  const projects = useAtomValue(threadProjectsAtom)
  const navigate = useNavigate()
  const [reloads, setReloads] = useState(0)
  const [loaded, setLoaded] = useState<{ readonly request: string; readonly page: Page }>()
  const [loadingMore, setLoadingMore] = useState(false)
  const request = `${projectId ?? ""}:${sessionId ?? ""}:${reloads}`
  const page = loaded?.page
  const loading = loaded?.request !== request || loadingMore

  const fetchPage = useCallback(
    (before: string | undefined) =>
      load({
        payload: {
          ...(projectId === undefined ? {} : { projectId }),
          ...(sessionId === undefined ? {} : { sessionId }),
          ...(before === undefined ? {} : { before }),
          limit: DECISIONS_PAGE,
        },
      }),
    [load, projectId, sessionId],
  )

  useEffect(() => {
    let current = true
    void fetchPage(undefined).then((exit) => {
      if (!current) return
      setLoaded({
        request,
        page: Exit.isSuccess(exit)
          ? { records: exit.value, more: exit.value.length === DECISIONS_PAGE }
          : { error: describeCause(exit.cause) },
      })
    })
    return () => {
      current = false
    }
  }, [fetchPage, request])

  const loadMore = async () => {
    if (page === undefined || "error" in page) return
    const last = page.records.at(-1)
    if (last === undefined) return
    setLoadingMore(true)
    const exit = await fetchPage(last.createdAt)
    setLoadingMore(false)
    setLoaded({
      request,
      page: Exit.isSuccess(exit)
        ? { records: [...page.records, ...exit.value], more: exit.value.length === DECISIONS_PAGE }
        : { error: describeCause(exit.cause) },
    })
  }

  const exportCsv = () => {
    if (page === undefined || "error" in page) return
    downloadText(
      `humanity-decisions-${fileStamp(new Date())}.csv`,
      decisionsToCsv(page.records),
      "text/csv",
    )
  }

  const openThread = (record: DecisionRecord) => {
    closeSettings()
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId: record.projectId, sessionId: record.sessionId },
    })
  }

  const projectList = AsyncResult.isSuccess(projects) ? projects.value : []

  const records = page === undefined || "error" in page ? [] : page.records

  return (
    <SettingsFrame
      id="settings-decisions"
      title="Decisions"
      item={
        <span className="flex min-w-0 flex-1 items-center">
          {views}
          <span className="ml-auto" />
          <IconButton
            variant="ghost"
            size="icon-sm"
            className="rounded-full text-muted-foreground"
            label="Export CSV"
            disabled={records.length === 0}
            onClick={exportCsv}
          >
            <Download />
          </IconButton>
          <IconButton
            variant="ghost"
            size="icon-sm"
            className="rounded-full text-muted-foreground"
            label="Refresh"
            disabled={loading}
            onClick={() => setReloads((count) => count + 1)}
          >
            <RefreshCw className={cn(loading && "animate-spin")} />
          </IconButton>
        </span>
      }
    >
      <SettingsScroll>
        {sessionId === undefined ? (
          <Select
            value={projectId ?? ALL}
            onValueChange={(value) =>
              showDecisionsOf(value === ALL ? {} : { projectId: value as ProjectId })
            }
          >
            <SelectTrigger className="max-w-full self-start" aria-label="Project">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Every project</SelectItem>
              {projectList.map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  {project.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p className="flex min-h-8 flex-wrap items-center gap-x-1 text-2sm text-muted-foreground">
            Only this thread.
            <Button
              variant="ghost"
              size="sm"
              className="h-7 rounded-full px-2 text-foreground"
              onClick={() => showDecisionsOf({})}
            >
              Show every thread
            </Button>
          </p>
        )}
        {page === undefined ? (
          <p className="flex items-center gap-2 py-6 text-2sm text-muted-foreground">
            <Spinner /> Reading the log…
          </p>
        ) : "error" in page ? (
          <p role="alert" className="py-6 text-2sm text-destructive">
            {page.error}
          </p>
        ) : records.length === 0 ? (
          <p className="py-6 text-2sm text-muted-foreground">
            No call has reached the permission check here yet.
          </p>
        ) : (
          byDay(records, new Date()).map(({ day, records: list }) => (
            <section key={day} aria-label={day} className="pt-5">
              <h3 className="pb-1 text-xs font-medium text-muted-foreground">{day}</h3>
              <ul>
                {list.map((record) => (
                  <DecisionRow
                    key={record.id}
                    record={record}
                    onOpenThread={
                      sessionId === undefined && record.threadTitle !== null
                        ? () => openThread(record)
                        : undefined
                    }
                    showThread={sessionId === undefined}
                  />
                ))}
              </ul>
            </section>
          ))
        )}
        {page !== undefined && !("error" in page) && page.more && (
          <Button
            variant="ghost"
            size="sm"
            className="mt-2 -ml-3 h-8 self-start rounded-full px-3 text-muted-foreground"
            disabled={loading}
            onClick={() => void loadMore()}
          >
            Show older
          </Button>
        )}
      </SettingsScroll>
    </SettingsFrame>
  )
}

const TIME: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" }

function DecisionRow({
  record,
  showThread,
  onOpenThread,
}: {
  readonly record: DecisionRecord
  readonly showThread: boolean
  readonly onOpenThread: (() => void) | undefined
}) {
  const ran = record.decision === "allow"
  const mode = AUTONOMY_LABELS[record.autonomy]
  const maker = record.decidedBy === "mode" ? mode : DECISION_MAKER_LABELS[record.decidedBy]
  const at = new Date(record.createdAt)
  return (
    <li className="flex items-baseline gap-4 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate font-mono text-xs" title={record.summary}>
          {record.summary}
        </p>
        <p className="flex min-w-0 gap-1.5 text-xs text-muted-foreground">
          {showThread && (
            <>
              {onOpenThread === undefined ? (
                <span className="truncate">{record.threadTitle ?? "Deleted thread"}</span>
              ) : (
                <button
                  type="button"
                  className="min-w-0 truncate rounded-sm text-left outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  title={record.projectName ?? undefined}
                  onClick={onOpenThread}
                >
                  {record.threadTitle}
                </button>
              )}
              <span aria-hidden="true">·</span>
            </>
          )}
          <time className="shrink-0" dateTime={record.createdAt} title={at.toLocaleString()}>
            {at.toLocaleTimeString(undefined, TIME)}
          </time>
        </p>
        {record.sensitivePath !== null && (
          <p className="truncate text-xs text-warning" title={record.sensitivePath}>
            Sensitive file: {record.sensitivePath}
          </p>
        )}
        {record.message !== null && record.decidedBy !== "mode" && (
          <p className="line-clamp-2 text-xs text-muted-foreground">{record.message}</p>
        )}
      </div>
      <span
        className={cn("shrink-0 text-xs", ran ? "text-muted-foreground" : "text-destructive")}
        title={record.decidedBy === "mode" ? undefined : `The thread was in ${mode}`}
      >
        {ran ? "Ran" : "Denied"} · {maker}
      </span>
    </li>
  )
}
