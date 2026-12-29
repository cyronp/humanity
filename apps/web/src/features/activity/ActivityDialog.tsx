import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import {
  type ActivityFile,
  type ActivityMap,
  isNoProject,
  type ProjectId,
  type Session,
  type SessionId,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { AsyncResult, Atom } from "effect/reactivity"
import { GitMerge, TriangleAlert } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { Choice } from "@/components/Choice"
import { FeatureDialog } from "@/components/FeatureDialog"
import { Pills } from "@/components/Pills"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { openMergeSimulator } from "@/features/merge-simulator/state"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { projectsAtom } from "@/features/projects/atoms"
import { allSessionsAtom } from "@/features/session/atoms"
import { requestGitView } from "@/features/session/panel/gitViewRequest"
import { dialogState } from "@/lib/dialogState"
import { HumanityClient } from "@/lib/rpc"
import { useTool } from "@/features/workflow/useWorkflow"
import {
  ACTIVITY_VIEW_LABELS,
  ACTIVITY_VIEWS,
  type ActivityView,
  groupActivity,
  overlapBranches,
} from "./activity.ts"

export const activityDialog = dialogState<{ readonly projectId?: ProjectId | undefined }>()

const activityAtom = Atom.family((projectId: ProjectId) =>
  HumanityClient.query("Activity.map", { projectId }),
)

const REFRESH_MS = 4_000

const COMMANDS: ReadonlyArray<PaletteCommand> = [
  {
    id: "activity.map",
    title: "See which files the agents work on",
    group: "General",
    keywords: ["activity", "map", "overlap", "conflict", "worktree"],
    run: () => activityDialog.show({}),
  },
]

const NONE: ReadonlyArray<PaletteCommand> = []

export function ActivityDialog() {
  usePaletteCommands("activity", useTool("mergeTools") ? COMMANDS : NONE)
  return (
    <FeatureDialog
      state={activityDialog}
      title="What the agents work on"
      description="Files being changed now, and uncommitted changes in every folder threads work in."
      className="sm:max-w-3xl"
    >
      {(value, close) => <Projects initial={value.projectId} close={close} />}
    </FeatureDialog>
  )
}

function Projects({
  initial,
  close,
}: {
  readonly initial: ProjectId | undefined
  readonly close: () => void
}) {
  const result = useAtomValue(projectsAtom)
  const [chosen, setChosen] = useState(initial)
  const projects = (AsyncResult.isSuccess(result) ? result.value : []).filter(
    (project) => !isNoProject(project.id),
  )
  const project = projects.find((each) => each.id === chosen) ?? projects[0]
  if (project === undefined) {
    return (
      <p className="well px-3.5 py-6 text-center text-2sm text-muted-foreground smooth-16">
        Add a project to see its threads here.
      </p>
    )
  }
  return (
    <>
      {projects.length > 1 && (
        <div className="px-1.5 pb-2">
          <Choice
            label="Project"
            value={project.id as string}
            options={projects.map((each) => ({ value: each.id as string, label: each.name }))}
            onChange={(id) => setChosen(projects.find((each) => each.id === id)?.id)}
          />
        </div>
      )}
      <Loaded key={project.id} projectId={project.id} close={close} />
    </>
  )
}

function Loaded({
  projectId,
  close,
}: {
  readonly projectId: ProjectId
  readonly close: () => void
}) {
  const atom = activityAtom(projectId)
  const result = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  useEffect(() => {
    const timer = setInterval(() => !document.hidden && refresh(), REFRESH_MS)
    return () => clearInterval(timer)
  }, [refresh])
  return (
    <AsyncView result={result} errorTitle="Could not read the activity">
      {(map) => <MapView map={map} projectId={projectId} close={close} />}
    </AsyncView>
  )
}

function MapView({
  map,
  projectId,
  close,
}: {
  readonly map: ActivityMap
  readonly projectId: ProjectId
  readonly close: () => void
}) {
  const [view, setView] = useState<ActivityView>("files")
  const all = useAtomValue(allSessionsAtom)
  const navigate = useNavigate()
  const sessions = useMemo(
    () => new Map((AsyncResult.isSuccess(all) ? all.value : []).map((each) => [each.id, each])),
    [all],
  )
  const branches = overlapBranches(map.files, [...sessions.values()])
  const overlaps = map.files.filter((file) => file.overlap).length

  const openChanges = (session: Session) => {
    close()
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId: session.projectId, sessionId: session.id },
    }).then(() => {
      // The thread may still be loading, and only then listens.
      let tries = 0
      const ask = () => {
        if (!requestGitView(session.id, "changes") && ++tries < 30) setTimeout(ask, 100)
      }
      ask()
    })
  }

  const threads = (ids: ReadonlyArray<SessionId>, note?: string) =>
    ids.map((id) => {
      const session = sessions.get(id)
      return (
        <span key={`${id}:${note}`} className="flex min-w-0 items-center gap-1">
          {session === undefined ? (
            "Removed thread"
          ) : (
            <button
              type="button"
              title="Show this thread's changes"
              onClick={() => openChanges(session)}
              className="max-w-52 truncate rounded-sm text-file-ref outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {session.title}
            </button>
          )}
          {note !== undefined && <span className="shrink-0">{note}</span>}
        </span>
      )
    })

  const row = (file: ActivityFile, withThreads: boolean) => (
    <li key={file.path} className="flex flex-col gap-0.5 py-1.5">
      <span className="flex min-w-0 items-center gap-1.5">
        {file.overlap && (
          <TriangleAlert
            role="img"
            aria-label="Changed in more than one place"
            className="size-3.5 shrink-0 text-warning"
          />
        )}
        <code className="min-w-0 truncate font-mono text-xs" title={file.path}>
          {file.path}
        </code>
        {file.editing.length > 0 && (
          <span className="shrink-0 text-xs text-muted-foreground">changing now</span>
        )}
      </span>
      {withThreads && (
        <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {threads(file.editing, "is changing it")}
          {threads(file.edited.filter((id) => !file.editing.includes(id)))}
          {threads(file.shared, "shares the folder")}
        </span>
      )}
    </li>
  )

  if (map.threads.length === 0) {
    return (
      <p className="well px-3.5 py-6 text-center text-2sm text-muted-foreground smooth-16">
        No open threads in this project.
      </p>
    )
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1.5 pb-2">
        <Pills
          label="Group"
          value={view}
          onChange={setView}
          options={ACTIVITY_VIEWS.map((value) => ({ value, label: ACTIVITY_VIEW_LABELS[value] }))}
        />
        {branches.length > 1 && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              close()
              openMergeSimulator({ projectId, branches })
            }}
          >
            <GitMerge />
            Try merging the {branches.length} that overlap
          </Button>
        )}
      </div>
      <ScrollArea className="well min-h-0 flex-1 smooth-16" viewportClassName="px-3.5 py-2">
        {map.files.length === 0 ? (
          <p className="py-6 text-center text-2sm text-muted-foreground">
            No uncommitted changes in {map.threads.length === 1 ? "this thread" : "these threads"}.
          </p>
        ) : view === "files" ? (
          <ul className="divide-y divide-border/50">{map.files.map((file) => row(file, true))}</ul>
        ) : (
          groupActivity(map, view).map((group) => (
            <section key={group.key} className="py-2">
              <h3 className="flex min-w-0 flex-wrap items-center gap-x-3 text-2sm font-medium">
                {view === "threads" ? (
                  threads(group.threads)
                ) : (
                  <>
                    <span className="min-w-0 truncate font-mono text-xs" title={group.key}>
                      {group.key}
                    </span>
                    <span className="flex flex-wrap gap-x-3 text-xs font-normal text-muted-foreground">
                      {threads(group.threads)}
                    </span>
                  </>
                )}
              </h3>
              {view === "threads" && (
                <p className="text-xs text-muted-foreground">
                  {map.threads.find((each) => each.sessionId === group.key)?.activity ?? "At rest"}
                </p>
              )}
              {group.files.length === 0 ? (
                <p className="py-1.5 text-xs text-muted-foreground">No uncommitted changes.</p>
              ) : (
                <ul className="pl-3">{group.files.map((file) => row(file, false))}</ul>
              )}
            </section>
          ))
        )}
      </ScrollArea>
      <p className="px-3 pt-2 text-xs text-muted-foreground">
        {overlaps === 0
          ? "No file is changed in two places."
          : `${overlaps} ${overlaps === 1 ? "file is" : "files are"} changed in more than one place.`}
        {map.cut && " There are more files than are listed."}
      </p>
    </>
  )
}
