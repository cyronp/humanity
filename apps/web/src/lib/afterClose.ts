import { useCallback, useRef } from "react"

/** Runs what a menu item asked for once the menu is gone, so the menu can't take the focus back. */
export const useAfterClose = () => {
  const pending = useRef<(() => void) | undefined>(undefined)
  const after = useCallback((run: () => void) => {
    pending.current = run
  }, [])
  const onCloseAutoFocus = useCallback((event: Event) => {
    const run = pending.current
    if (run === undefined) return
    pending.current = undefined
    event.preventDefault()
    run()
  }, [])
  return { after, onCloseAutoFocus }
}
