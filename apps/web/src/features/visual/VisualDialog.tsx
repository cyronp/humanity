import { useAtomValue } from "@effect/atom-react"
import { useState } from "react"
import { AsyncView } from "@/components/AsyncView"
import { FeatureDialog } from "@/components/FeatureDialog"
import { Pills } from "@/components/Pills"
import { desktopPreview } from "@/features/browser/desktop"
import {
  evidenceAtom,
  pageStage,
  type VisualRequest,
  visualDialog,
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

export function VisualDialog() {
  return (
    <FeatureDialog
      state={visualDialog}
      title="Visual checks"
      description="Pictures, screen sizes and recorded steps of this thread's app."
      className="h-[88vh] max-h-[88vh] w-[min(96vw,1400px)] max-w-none sm:max-w-none"
    >
      {(request) => (
        <Views key={`${request.sessionId}:${request.view}:${request.pairId}`} request={request} />
      )}
    </FeatureDialog>
  )
}

function Views({ request }: { readonly request: VisualRequest }) {
  const { sessionId } = request
  const [view, setView] = useState<VisualView>(request.view ?? "compare")
  const evidence = useAtomValue(evidenceAtom(sessionId))
  const [stage] = useState(() => pageStage(sessionId))
  const [url] = useState(() => stage?.url() ?? undefined)
  const native = desktopPreview() !== undefined
  const [sizes] = useState(() =>
    VIEWPORTS.map(({ id, label, width, height }) => ({ id, label, width, height, server: url })),
  )
  return (
    <>
      <div className="px-1.5 pb-2">
        <Pills label="View" value={view} onChange={setView} options={VIEWS} />
      </div>
      {view === "sizes" ? (
        native && url !== undefined ? (
          <SyncedPages pages={sizes} initialPath={pathOf(url)} />
        ) : (
          <p className="well px-4 py-10 text-center text-2sm text-pretty text-muted-foreground smooth-16">
            {native
              ? "Open the app in this thread's Browser first."
              : "Three pages that move together need the desktop app. In a web browser, pick a device in the Browser's menu instead."}
          </p>
        )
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
              <StepsView request={request} evidence={value} server={url} canRun={native} />
            )
          }
        </AsyncView>
      )}
    </>
  )
}
