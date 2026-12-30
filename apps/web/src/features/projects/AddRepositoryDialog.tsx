import { lazy, Suspense, useState } from "react"
import { useAddRepositoryOpen } from "./addRepository.ts"

const AddRepositoryDialogBody = lazy(() =>
  import("./AddRepositoryDialogBody.tsx").then((module) => ({
    default: module.AddRepositoryDialog,
  })),
)

export function AddRepositoryDialog() {
  const open = useAddRepositoryOpen()
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)
  if (!mounted) return null
  return (
    <Suspense fallback={null}>
      <AddRepositoryDialogBody />
    </Suspense>
  )
}
