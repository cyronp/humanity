import { matchesShortcut, type ShortcutKey } from "@/lib/shortcuts"

export interface OpenFileRequest {
  readonly path: string
  readonly line: number | null
  readonly column?: number | null | undefined
}

const pending = new Map<string, OpenFileRequest>()
const openers = new Set<(sessionId: string) => void>()

export const requestOpenFile = (
  sessionId: string,
  path: string,
  line: number | null = null,
  column: number | null = null,
) => {
  pending.set(sessionId, { path, line, column })
  for (const opener of openers) opener(sessionId)
}

export const onOpenFileRequest = (listener: (sessionId: string) => void) => {
  openers.add(listener)
  return () => void openers.delete(listener)
}

export const takeOpenFileRequest = (sessionId: string): OpenFileRequest | undefined => {
  const request = pending.get(sessionId)
  pending.delete(sessionId)
  return request
}

export type FilesAction = "quickOpen" | "search" | "replace"

const actions = new Map<string, FilesAction>()

export const requestFilesAction = (sessionId: string, action: FilesAction) => {
  actions.set(sessionId, action)
  for (const opener of openers) opener(sessionId)
}

export const takeFilesAction = (sessionId: string): FilesAction | undefined => {
  const action = actions.get(sessionId)
  actions.delete(sessionId)
  return action
}

export const filesActionFor = (event: ShortcutKey, mac: boolean): FilesAction | undefined =>
  matchesShortcut("files.quickOpen", event, mac)
    ? "quickOpen"
    : matchesShortcut("files.search", event, mac)
      ? "search"
      : matchesShortcut("files.replace", event, mac)
        ? "replace"
        : undefined
