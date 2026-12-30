import type { Session } from "@humanity/contracts"
import { lazy, Suspense } from "react"
import { FeatureDialog } from "@/components/FeatureDialog"
import { dialogState } from "@/lib/dialogState"

const ArenaPreviewBody = lazy(() => import("./ArenaPreviewBody.tsx"))

export interface ArenaPreviewRequest {
  readonly groupId: string
  readonly runs: ReadonlyArray<{ readonly session: Session; readonly name: string }>
}

export const arenaPreviewDialog = dialogState<ArenaPreviewRequest>()

export function ArenaPreviewDialog() {
  return (
    <FeatureDialog
      state={arenaPreviewDialog}
      title="Compare the runs side by side"
      description="The same page in every run."
      className="max-h-[88vh] has-[[data-pages]]:h-[88vh] has-[[data-pages]]:w-[min(96vw,1400px)] has-[[data-pages]]:max-w-none"
    >
      {(request) => (
        <Suspense fallback={null}>
          <ArenaPreviewBody key={request.groupId} request={request} />
        </Suspense>
      )}
    </FeatureDialog>
  )
}
