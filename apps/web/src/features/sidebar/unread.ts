const keptUnread = new Set<string>()

export const keepUnread = (sessionId: string) => void keptUnread.add(sessionId)

export const isKeptUnread = (sessionId: string) => keptUnread.has(sessionId)

export const releaseUnread = (sessionId: string) => void keptUnread.delete(sessionId)

export const isLooking = () => document.visibilityState === "visible" && document.hasFocus()
