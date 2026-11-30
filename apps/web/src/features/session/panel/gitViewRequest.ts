import { type GitView, storeGitView } from "./shelf.ts"

const listeners = new Set<(view: GitView) => void>()

export const requestGitView = (view: GitView): boolean => {
  if (listeners.size === 0) return false
  storeGitView(view)
  for (const listener of listeners) listener(view)
  return true
}

export const onGitViewRequest = (listener: (view: GitView) => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
