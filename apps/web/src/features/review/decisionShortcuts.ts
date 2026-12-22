import { useEffect, useEffectEvent } from "react"

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

export const decisionShortcutKey = (key: string): "allow" | "deny" | "comment" | undefined =>
  key === "a" ? "allow" : key === "d" ? "deny" : key === "c" ? "comment" : undefined

export const useDecisionShortcuts = (cardSelector: string | undefined) => {
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      cardSelector === undefined ||
      event.repeat ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey
    )
      return
    if (document.querySelector('[role="dialog"]') !== null) return
    if (isTyping(event.target)) {
      if (event.key === "Escape") (event.target as HTMLElement).blur()
      return
    }
    const action = decisionShortcutKey(event.key)
    if (action === undefined) return
    const target = document.querySelector<HTMLElement>(`${cardSelector} [data-decide="${action}"]`)
    if (target === null) return
    if (action === "comment") target.focus()
    else target.click()
    event.preventDefault()
  })

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener("keydown", listener)
    return () => window.removeEventListener("keydown", listener)
  }, [])
}
