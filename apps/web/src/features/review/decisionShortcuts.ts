import { useEffect, useEffectEvent } from "react"
import { useIsActivePane } from "@/lib/activePane"

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

const STILL_TYPING_MS = 1_000

interface Key {
  readonly key: string
  readonly timeStamp: number
}

export const typingGuard = () => {
  let typedAt = Number.NEGATIVE_INFINITY
  return {
    typed: ({ key, timeStamp }: Key) => {
      typedAt = key === "Escape" ? Number.NEGATIVE_INFINITY : timeStamp
    },
    stillTyping: ({ timeStamp }: Pick<Key, "timeStamp">): boolean => {
      if (timeStamp - typedAt >= STILL_TYPING_MS) return false
      typedAt = timeStamp
      return true
    },
  }
}

const guard = typingGuard()

if (typeof window !== "undefined") {
  window.addEventListener(
    "keydown",
    (event) => {
      if (isTyping(event.target)) guard.typed(event)
    },
    true,
  )
}

export const stillTyping = guard.stillTyping

export const decisionShortcutKey = (key: string): "allow" | "deny" | "comment" | undefined =>
  key === "a" ? "allow" : key === "d" ? "deny" : key === "c" ? "comment" : undefined

export const useDecisionShortcuts = (cardSelector: string | undefined) => {
  const active = useIsActivePane()
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      !active ||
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
    if (stillTyping(event) || action === undefined) return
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
