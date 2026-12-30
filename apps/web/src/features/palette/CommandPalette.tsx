import { lazy, type ReactNode, Suspense, useCallback, useEffect, useState } from "react"
import { preloadWhenIdle } from "@/lib/preload"
import { insideTerminal, isMac } from "@/lib/shortcuts"
import type { ThreadFilters } from "./filters.ts"
import { isPaletteShortcut } from "./registry.ts"

const loadDialog = () => import("./CommandPaletteDialog.tsx")

const CommandPaletteDialog = lazy(() =>
  loadDialog().then((module) => ({ default: module.CommandPaletteDialog })),
)

export interface MessageSearch {
  readonly Results: (props: {
    readonly query: string
    readonly filters?: ThreadFilters | undefined
    readonly onPick: () => void
  }) => ReactNode
}

export function CommandPalette({ messages }: { readonly messages?: MessageSearch | undefined }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  useEffect(() => preloadWhenIdle(loadDialog), [])

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!isPaletteShortcut(event, isMac()) || insideTerminal(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      setOpen((current) => !current)
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [])

  if (!open) return null
  return (
    <Suspense fallback={null}>
      <CommandPaletteDialog messages={messages} onClose={close} />
    </Suspense>
  )
}
