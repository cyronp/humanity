import type { FileDiff } from "@humanity/contracts"
import { hunkHeader } from "@humanity/diff"
import { useCallback, useState } from "react"
import { readStored, writeStoredJson } from "@/lib/storage"

export const diffSignature = (file: FileDiff): string =>
  [
    file.kind,
    file.previousPath ?? "",
    file.binary ? "binary" : "",
    ...file.hunks.map((hunk) => `${hunkHeader(hunk)}|${hunk.lines.join("\n").length}`),
  ].join(";")

export const parseViewed = (raw: string | null): Readonly<Record<string, string>> => {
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

export const viewStateOf = (
  viewed: Readonly<Record<string, string>>,
  key: string,
  file: FileDiff,
): ViewState => {
  const seen = viewed[key]
  if (seen === undefined) return "unviewed"
  return seen === diffSignature(file) ? "viewed" : "changed"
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

export const useViewedFiles = (sessionId: string) => {
  const [viewed, setViewedState] = useState(() => parseViewed(readStored(storageKey(sessionId))))
  const setViewed = useCallback(
    (key: string, file: FileDiff, next: boolean) =>
      setViewedState((current) => {
        const { [key]: _dropped, ...rest } = current
        const updated = next ? { ...rest, [key]: diffSignature(file) } : rest
        writeStoredJson(storageKey(sessionId), updated)
        return updated
      }),
    [sessionId],
  )
  return { viewed, setViewed }
}
