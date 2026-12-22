import { useNavigate } from "@tanstack/react-router"
import { useEffect } from "react"
import { insideTerminal, isMac, matchesShortcut } from "@/lib/shortcuts"

export function NewThreadShortcut() {
  const navigate = useNavigate()
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || insideTerminal(event.target)) return
      if (!matchesShortcut("thread.new", event, isMac())) return
      event.preventDefault()
      void navigate({ to: "/" })
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [navigate])
  return null
}
