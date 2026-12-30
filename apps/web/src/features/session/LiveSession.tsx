import { useAtomValue } from "@effect/atom-react"
import type { Project, SessionId, TerminalOwner } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { useMemo, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Skeleton } from "@/components/ui/skeleton"
import { AppHeader } from "@/features/layout/AppHeader"
import { WorkspaceFrame } from "@/features/layout/WorkspaceFrame"
import { describeCause } from "@/lib/errors"
import { sessionStableViewAtom } from "./atoms.ts"
import type { SessionView } from "./state.ts"
import { Workspace, type WorkspaceSearch } from "./Workspace.tsx"

const NO_SEARCH: WorkspaceSearch = {}

const viewOf = (result: AsyncResult.AsyncResult<SessionView | undefined, unknown>) =>
  AsyncResult.isSuccess(result) ? result.value : undefined

export function LiveSession({
  project,
  sessionId,
  search,
}: {
  readonly project: Project
  readonly sessionId: SessionId
  readonly search: WorkspaceSearch
}) {
  const [shown, setShown] = useState({ project, sessionId })
  const target = useAtomValue(sessionStableViewAtom(sessionId))
  const held = useAtomValue(sessionStableViewAtom(shown.sessionId))
  const terminalOwner = useMemo((): TerminalOwner => ({ _tag: "Session", sessionId }), [sessionId])
  const switching = shown.sessionId !== sessionId
  const settled = viewOf(target) !== undefined || AsyncResult.isFailure(target)
  if (switching ? settled : shown.project !== project) setShown({ project, sessionId })

  const view = viewOf(held)
  if (view !== undefined)
    return (
      <div className="contents" inert={switching} aria-busy={switching || undefined}>
        <Workspace
          key={view.session.id}
          project={shown.project}
          view={view}
          search={switching ? NO_SEARCH : search}
        />
      </div>
    )
  const result = switching ? target : held
  const failed = AsyncResult.isFailure(result)
  return (
    <WorkspaceFrame
      terminals={failed ? undefined : { owner: terminalOwner, unavailable: "Opening the thread…" }}
      header={(actions) => <AppHeader actions={actions}>{null}</AppHeader>}
    >
      {AsyncResult.isFailure(result) ? (
        <div className="min-h-0 flex-1 p-6 pt-14">
          <ErrorNote title="Could not open the thread" message={describeCause(result.cause)} />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-6 pt-14" aria-busy="true">
          <Skeleton className="h-10 w-1/2" />
          <Skeleton className="h-40 w-full" />
        </div>
      )}
    </WorkspaceFrame>
  )
}
