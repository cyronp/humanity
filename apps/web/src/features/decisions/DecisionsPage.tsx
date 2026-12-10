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
import { Download, RefreshCw, ShieldAlert } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { projectsAtom } from "@/features/projects/atoms"
import { downloadText, fileStamp } from "@/lib/download"
import { describeCause } from "@/lib/errors"
import {
  closeDecisions,
  DECISIONS_PAGE,
  decisionHistoryAtom,
  type DecisionsScope,
} from "./decisions.ts"

const ALL = "all"

const AUTONOMY_LABELS: Readonly<Record<DecisionRecord["autonomy"], string>> = {
  ask: "Ask me",
  accept_edits: "Accept edits",
  auto: "Auto mode",
}

const timeOf = (iso: string): string => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
}

type Page =
  | { readonly records: ReadonlyArray<DecisionRecord>; readonly more: boolean }
  | { readonly error: string }

export default function DecisionsPage({ scope }: { readonly scope: DecisionsScope }) {
  const load = useAtomSet(decisionHistoryAtom, { mode: "promiseExit" })
  const projects = useAtomValue(projectsAtom)
  const navigate = useNavigate()
  const [projectId, setProjectId] = useState<ProjectId | undefined>(scope.projectId)
  const sessionId = scope.sessionId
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
    closeDecisions()
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId: record.projectId, sessionId: record.sessionId },
    })
  }

  const projectList = AsyncResult.isSuccess(projects) ? projects.value : []

  return (
    <div className="flex min-h-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {sessionId === undefined ? (
          <Select
            value={projectId ?? ALL}
            onValueChange={(value) =>
              setProjectId(value === ALL ? undefined : (value as ProjectId))
            }
          >
            <SelectTrigger className="w-56" aria-label="Project">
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
          <p className="text-sm text-muted-foreground">This thread only.</p>
        )}
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            disabled={page === undefined || "error" in page || page.records.length === 0}
            onClick={exportCsv}
          >
            <Download />
            Export CSV
          </Button>
          <IconButton
            variant="ghost"
            size="icon-sm"
            label="Refresh"
            disabled={loading}
            onClick={() => setReloads((count) => count + 1)}
          >
            <RefreshCw className={cn(loading && "animate-spin")} />
          </IconButton>
        </div>
      </div>
      {page === undefined ? (
        <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
          <Spinner /> Reading the log…
        </div>
      ) : "error" in page ? (
        <p className="text-sm text-destructive">{page.error}</p>
      ) : page.records.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          No call has reached the permission check here yet.
        </p>
      ) : (
        <div className="flex flex-col">
          <table className="w-full table-fixed text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="w-28 py-2 font-medium">Time</th>
                {sessionId === undefined && <th className="w-44 py-2 font-medium">Thread</th>}
                <th className="py-2 font-medium">Call</th>
                <th className="w-20 py-2 font-medium">Result</th>
                <th className="w-36 py-2 font-medium">Decided by</th>
              </tr>
            </thead>
            <tbody>
              {page.records.map((record) => (
                <tr key={record.id} className="border-b align-top last:border-b-0">
                  <td className="py-2 pr-2 text-xs whitespace-nowrap text-muted-foreground">
                    {timeOf(record.createdAt)}
                  </td>
                  {sessionId === undefined && (
                    <td className="truncate py-2 pr-2">
                      <button
                        type="button"
                        className="max-w-full truncate text-left hover:underline"
                        title={record.projectName ?? undefined}
                        onClick={() => openThread(record)}
                      >
                        {record.threadTitle ?? "Deleted thread"}
                      </button>
                    </td>
                  )}
                  <td className="py-2 pr-2">
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="truncate font-mono text-xs" title={record.summary}>
                        {record.summary}
                      </span>
                      {record.sensitivePath !== null && (
                        <span className="flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                          <ShieldAlert className="size-3" />
                          Sensitive: {record.sensitivePath}
                        </span>
                      )}
                      {record.message !== null && record.decidedBy !== "mode" && (
                        <span className="line-clamp-2 text-xs text-muted-foreground">
                          {record.message}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-2 pr-2">
                    <Badge variant={record.decision === "allow" ? "secondary" : "destructive"}>
                      {record.decision === "allow" ? "Ran" : "Denied"}
                    </Badge>
                  </td>
                  <td className="py-2 text-xs">
                    <div>{DECISION_MAKER_LABELS[record.decidedBy]}</div>
                    <div className="text-muted-foreground">{AUTONOMY_LABELS[record.autonomy]}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {page.more && (
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 self-center"
              disabled={loading}
              onClick={() => void loadMore()}
            >
              Show older decisions
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
