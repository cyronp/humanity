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
