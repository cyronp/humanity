import { lazy, Suspense } from "react"
import { FeatureDialog } from "@/components/FeatureDialog"
import { memoryFilesDialog } from "./atoms.ts"

const MemoryFilesBody = lazy(() => import("./MemoryFilesBody.tsx"))

export function MemoryFilesDialog() {
  return (
    <FeatureDialog
      state={memoryFilesDialog}
      className="sm:max-w-2xl"
      title="Memory as Markdown"
      description="Write the approved entries to a file of the project, or read one. What you read waits for your approval."
    >
      {({ projectId }, close) => (
        <Suspense fallback={null}>
          <MemoryFilesBody key={projectId} projectId={projectId} onDone={close} />
        </Suspense>
      )}
    </FeatureDialog>
  )
}
