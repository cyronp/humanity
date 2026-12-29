import { useAtomValue } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { useEffect, useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { Pills } from "@/components/Pills"
import { desktopPreview } from "@/features/browser/desktop"
import { GuestHeader, PaneWell } from "@/features/session/panel/Pane"
import { registry } from "@/lib/registry"
import {
  evidenceAtom,
  type PageStage,
  usePageStage,
  type VisualRequest,
  visualPanel,
  type VisualView,
} from "./atoms.ts"
import { CompareView } from "./CompareView.tsx"
import { pathOf, VIEWPORTS } from "./flow.ts"
import { StepsView } from "./StepsView.tsx"
import { SyncedPages } from "./SyncedPages.tsx"

const VIEWS: ReadonlyArray<{ readonly value: VisualView; readonly label: string }> = [
  { value: "compare", label: "Before and after" },
  { value: "sizes", label: "Three sizes" },
  { value: "steps", label: "Steps" },
]

/** Pictures, screen sizes and recorded steps of a thread's app, next to the thread. */
function VisualPanel({
  session,
  visible,
  onClose,
}: {
  readonly session: Session
  readonly visible: boolean
  readonly onClose: () => void
}) {
  const { request = { sessionId: session.id }, at } = visualPanel.use(session.id)
  return <Views key={at} request={request} session={session} visible={visible} onClose={onClose} />
}

function Views({
  request,
  session,
  visible,
  onClose,
}: {
  readonly request: VisualRequest
  readonly session: Session
  readonly visible: boolean
  readonly onClose: () => void
}) {
  const { sessionId } = request
  const [view, setView] = useState<VisualView>(request.view ?? "compare")
  const evidence = useAtomValue(evidenceAtom(sessionId))
  const stage = usePageStage(sessionId)
  const native = desktopPreview() !== undefined
  // A turn that ended may have made what was checked before it outdated.
  useEffect(() => {
    if (visible) registry.refresh(evidenceAtom(sessionId))
  }, [visible, session.status, sessionId])
  return (
    <>
      <GuestHeader name="Visual checks" onClose={onClose}>
        <Pills label="View" value={view} onChange={setView} options={VIEWS} />
      </GuestHeader>
      <PaneWell>
        {view === "sizes" ? (
          <Sizes stage={stage} native={native} />
        ) : (
          <AsyncView result={evidence} errorTitle="Could not read the visual checks">
            {(value) =>
              view === "compare" ? (
                <CompareView
                  sessionId={sessionId}
                  evidence={value}
                  stage={stage}
                  initial={request.pairId}
                />
              ) : (
                <StepsView
                  request={request}
                  evidence={value}
                  server={stage?.url() ?? undefined}
                  canRun={native}
                  onKept={() => visualPanel.update({ sessionId, view: "steps" })}
                />
              )
            }
          </AsyncView>
        )}
      </PaneWell>
    </>
  )
}

function Sizes({
  stage,
  native,
}: {
  readonly stage: PageStage | undefined
  readonly native: boolean
}) {
  const url = stage?.url() ?? undefined
  if (!native || url === undefined) {
    return (
      <p className="px-4 py-10 text-center text-2sm text-pretty text-muted-foreground">
        {native
          ? "Open the app in this thread's Browser first."
          : "Three pages that move together need the desktop app. In a web browser, pick a device in the Browser's menu instead."}
      </p>
    )
  }
  return <SizedPages url={url} />
}

/** Starts at the page the Browser shows, and goes its own way from there. */
function SizedPages({ url }: { readonly url: string }) {
  const [start] = useState(() => ({
    path: pathOf(url),
    pages: VIEWPORTS.map(({ id, label, width, height }) => ({
      id,
      label,
      width,
      height,
      server: url,
    })),
  }))
  return (
    <div className="flex min-h-0 flex-1 flex-col p-1.5">
      <SyncedPages pages={start.pages} initialPath={start.path} />
    </div>
  )
}

export default VisualPanel
