import type { DiffScope, FileDiff } from "@humanity/contracts"
import { hunkHeader } from "@humanity/diff"
import { useCallback, useState } from "react"
import { readStored, writeStoredJson } from "@/lib/storage"

export type ViewedFiles = Readonly<Record<string, string>>

const textHash = (text: string): string => {
  let hash = 5381
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash, 33) ^ text.charCodeAt(index)
  }
  return (hash >>> 0).toString(36)
}

const signatures = new WeakMap<FileDiff, string>()

export const diffSignature = (file: FileDiff): string => {
  const known = signatures.get(file)
  if (known !== undefined) return known
  const signature = [
    file.kind,
    file.previousPath ?? "",
    file.binary ? "binary" : "",
    ...file.hunks.map((hunk) => `${hunkHeader(hunk)}|${textHash(hunk.lines.join("\n"))}`),
  ].join(";")
  signatures.set(file, signature)
  return signature
}

export const parseViewed = (raw: string | null): ViewedFiles => {
  try {
    const parsed: unknown = JSON.parse(raw ?? "null")
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    )
  } catch {
    return {}
  }
}

export type ViewState = "unviewed" | "viewed" | "changed"

const SCOPE_PREFIXES = { uncommitted: "", branch: "branch|", turn: "turn|" } as const

const slotOf = (scope: DiffScope, key: string): string =>
  `${SCOPE_PREFIXES[typeof scope === "string" ? scope : "turn"]}${key}`

const sameSlots = (viewed: ViewedFiles, key: string, signature: string): ReadonlyArray<string> =>
  Object.values(SCOPE_PREFIXES)
    .map((prefix) => `${prefix}${key}`)
    .filter((slot) => viewed[slot] === signature)

export const viewStateOf = (
  viewed: ViewedFiles,
  key: string,
  file: FileDiff,
  scope: DiffScope = "uncommitted",
): ViewState => {
  if (sameSlots(viewed, key, diffSignature(file)).length > 0) return "viewed"
  return typeof scope === "string" && viewed[slotOf(scope, key)] !== undefined
    ? "changed"
    : "unviewed"
}

export const markViewed = (
  viewed: ViewedFiles,
  key: string,
  file: FileDiff,
  scope: DiffScope,
  next: boolean,
): ViewedFiles => {
  const signature = diffSignature(file)
  const own = slotOf(scope, key)
  if (next) return { ...viewed, [own]: signature }
  const dropped = new Set([own, ...sameSlots(viewed, key, signature)])
  return Object.fromEntries(Object.entries(viewed).filter(([slot]) => !dropped.has(slot)))
}

export const nextUnviewed = (
  states: ReadonlyArray<ViewState>,
  from: number,
): number | undefined => {
  for (let step = 1; step < states.length; step += 1) {
    const at = (from + step) % states.length
    if (states[at] !== "viewed") return at
  }
  return undefined
}

const storageKey = (sessionId: string) => `humanity.viewed.${sessionId}`

export const useViewedFiles = (sessionId: string, scope: DiffScope) => {
  const [viewed, setViewedState] = useState(() => parseViewed(readStored(storageKey(sessionId))))
  const setViewed = useCallback(
    (key: string, file: FileDiff, next: boolean) =>
      setViewedState((current) => {
        const updated = markViewed(current, key, file, scope, next)
        writeStoredJson(storageKey(sessionId), updated)
        return updated
      }),
    [sessionId, scope],
  )
  return { viewed, setViewed }
}
