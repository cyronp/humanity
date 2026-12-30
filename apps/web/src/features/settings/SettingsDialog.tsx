import { lazy, Suspense, useState } from "react"
import { useSettings } from "./settings.ts"

const SettingsDialogBody = lazy(() =>
  import("./SettingsDialogBody.tsx").then((module) => ({ default: module.SettingsDialog })),
)

export function SettingsDialog() {
  const { open } = useSettings()
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)
  if (!mounted) return null
  return (
    <Suspense fallback={null}>
      <SettingsDialogBody />
    </Suspense>
  )
}
