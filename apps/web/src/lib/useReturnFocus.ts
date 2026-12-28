import { useCallback, useRef } from "react"

export const useReturnFocus = () => {
  const from = useRef<HTMLElement | null>(null)
  const remember = useCallback(() => {
    const active = document.activeElement
    from.current = active instanceof HTMLElement && active !== document.body ? active : null
  }, [])
  const onCloseAutoFocus = useCallback((event: Event) => {
    const back = from.current
    from.current = null
    const active = document.activeElement
    const left = event.target instanceof Node && event.target.contains(active)
    if (back?.isConnected !== true || (active !== document.body && !left)) return
    event.preventDefault()
    back.focus()
  }, [])
  return { remember, onCloseAutoFocus }
}
