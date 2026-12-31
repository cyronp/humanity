import { useAtomValue } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { GitFork, GitMerge, TriangleAlert } from "lucide-react"
import { type ReactNode, useMemo } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import { appPanel } from "@/features/layout/appPanelState"
import { allSessionsAtom } from "@/features/session/atoms"
import { requestOpenFile } from "@/features/files/openRequest"
import { ThreadAnchor } from "@/features/panes/ThreadAnchor"
import { ToolOffer } from "@/features/workflow/ToolOffer"
import { useTool } from "@/features/workflow/useWorkflow"
import { useAllTelemetry } from "./atoms.ts"
import { fileOverlapSummary, type ThreadOverlap, threadOverlaps } from "./overlaps.ts"

export const useThreadOverlaps = (session: Session) => {
  const sessions = useAtomValue(allSessionsAtom)
  const telemetry = useAllTelemetry()
  return useMemo(
    () => threadOverlaps(session, AsyncResult.isSuccess(sessions) ? sessions.value : [], telemetry),
    [session, sessions, telemetry],
  )
}

export function FileOverlap({
  session,
  path,
  overlaps,
}: {
  readonly session: Session
  readonly path: string
  readonly overlaps: ReadonlyArray<ThreadOverlap>
}) {
  const here = overlaps.flatMap((overlap) =>
    overlap.files.includes(path) ? [{ session: overlap.session, files: [path] }] : [],
  )
  if (here.length === 0) return null
  const summary = fileOverlapSummary(here)
  return (
    <OverlapPopover session={session} overlaps={here}>
      <Hint label={summary}>
        <button
          type="button"
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-warning hover:bg-warning/10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          aria-label={summary}
        >
          <TriangleAlert className="size-3.5" />
        </button>
      </Hint>
    </OverlapPopover>
  )
}

function OverlapPopover({
  session,
  overlaps,
  children,
}: {
  readonly session: Session
  readonly overlaps: ReadonlyArray<ThreadOverlap>
  readonly children: ReactNode
}) {
  const simulates = useTool("mergeTools")
  const simulate = () =>
    appPanel.show({
      kind: "merge",
      projectId: session.projectId,
      branches: [
        session.branch!,
        ...overlaps
          .map((o) => o.session.branch)
          .filter((b): b is string => b !== null && b !== session.branch),
      ],
    })
  const mergeable = session.branch !== null && overlaps.some((o) => o.session.branch !== null)
  return (
    <Popover>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-96 p-0">
        <div className="border-b px-3 py-2">
          <p className="text-2sm font-medium">Files other threads also changed</p>
          <p className="text-2sm text-muted-foreground">
            They change the same files, so merging may conflict.
          </p>
        </div>
        <ScrollArea viewportClassName="max-h-80">
          <div className="flex flex-col divide-y">
            {overlaps.map(({ session: other, files }) => (
              <div key={other.id} className="flex flex-col gap-1 px-3 py-2">
                <Hint label="Alt+click to open beside">
                  <ThreadAnchor
                    thread={other}
                    className="flex min-w-0 items-center gap-1.5 text-2sm font-medium text-file-ref hover:underline"
                  >
                    <span className="truncate">{other.title}</span>
                  </ThreadAnchor>
                </Hint>
                <span className="flex min-w-0 items-center gap-1 font-mono text-xs text-muted-foreground">
                  <GitFork className="size-3 shrink-0" />
                  <span className="truncate">{other.branch}</span>
                </span>
                <ul className="flex flex-col">
                  {files.map((file) => (
                    <li key={file}>
                      <button
                        type="button"
                        onClick={() => requestOpenFile(session.id, file)}
                        title={`Open ${file} in Files`}
                        className="max-w-full truncate font-mono text-xs hover:underline"
                      >
                        {file}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </ScrollArea>
        {mergeable &&
          (simulates ? (
            <div className="border-t px-3 py-2">
              <Button variant="outline" size="xs" className="w-full" onClick={simulate}>
                <GitMerge className="size-3.5" />
                Simulate merge together
              </Button>
            </div>
          ) : (
            <ToolOffer
              tool="mergeTools"
              icon={<GitMerge />}
              action="Try it"
              onTurnedOn={simulate}
              className="border-t py-0.5 pr-1.5 pl-3"
            >
              Find out now whether they merge.
            </ToolOffer>
          ))}
      </PopoverContent>
    </Popover>
  )
}
