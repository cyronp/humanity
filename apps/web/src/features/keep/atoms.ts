import { useAtomValue } from "@effect/atom-react"
import {
  type BookmarkDraft,
  isNoProject,
  type MemorySource,
  type ProjectId,
} from "@humanity/contracts"
import { Atom, AsyncResult } from "effect/reactivity"
import { createContext, useCallback, useContext, useEffect, useMemo } from "react"
import { bookmarksAtom } from "@/features/library/atoms"
import { architectureDecisionsAtom, EVERY_PROJECT, memoriesAtom } from "@/features/memory/atoms"
import { useTool } from "@/features/workflow/useWorkflow"
import { registry } from "@/lib/registry"
import { type KeepKind, type Kept, keptByMessage, NOTHING_SAVED, type Saved } from "./keeping.ts"

/** Something the human is about to keep, shown as a card where it came from. */
export interface KeepRequest {
  readonly projectId: ProjectId | null
  readonly text: string
  readonly source: MemorySource
  readonly kind?: KeepKind
  /** The message a bookmark would point at. Without it, a bookmark is not offered. */
  readonly bookmark?: Omit<BookmarkDraft, "title" | "note"> & { readonly title: string }
}

const openAtom = Atom.make<ReadonlyMap<string, KeepRequest>>(new Map()).pipe(Atom.keepAlive)

const change = (place: string, request: KeepRequest | undefined) => {
  const next = new Map(registry.get(openAtom))
  if (request === undefined) next.delete(place)
  else next.set(place, request)
  registry.set(openAtom, next)
}

/** Opens the card under a message, or at the end of a thread. */
export const openKeep = (place: string, request: KeepRequest): void => change(place, request)
export const closeKeep = (place: string): void => change(place, undefined)
export const useOpenKeep = (place: string): KeepRequest | undefined =>
  useAtomValue(openAtom).get(place)

/** Where the card of a whole thread opens, for what came from no message. */
export const threadPlace = (sessionId: string): string => `thread:${sessionId}`

const savedAtom = Atom.family((key: string) => {
  const { scope, memory, library } = JSON.parse(key) as {
    readonly scope: string
    readonly memory: boolean
    readonly library: boolean
  }
  return Atom.make((get): Saved => {
    const memories = memory ? get(memoriesAtom(scope)) : undefined
    const decisions = memory ? get(architectureDecisionsAtom(scope)) : undefined
    const bookmarks = library ? get(bookmarksAtom) : undefined
    return {
      memories:
        memories !== undefined && AsyncResult.isSuccess(memories) ? memories.value.memories : [],
      decisions: decisions !== undefined && AsyncResult.isSuccess(decisions) ? decisions.value : [],
      bookmarks: bookmarks !== undefined && AsyncResult.isSuccess(bookmarks) ? bookmarks.value : [],
    }
  })
})

export interface ThreadKeeps {
  readonly saved: Saved
  readonly byMessage: ReadonlyMap<string, ReadonlyArray<Kept>>
  /** Reads the entries again, for one that was suggested after they were read. */
  readonly refresh: () => void
}

const NO_KEEPS: ThreadKeeps = {
  saved: NOTHING_SAVED,
  byMessage: new Map(),
  refresh: () => undefined,
}

export const ThreadKeepsContext = createContext<ThreadKeeps>(NO_KEEPS)
export const useThreadKeeps = (): ThreadKeeps => useContext(ThreadKeepsContext)

export const scopeOf = (projectId: ProjectId | null): string =>
  projectId === null || isNoProject(projectId) ? EVERY_PROJECT : projectId

/** What was kept from a thread. `moment` changes when the server may have noticed something new. */
export const useKeepsOf = (projectId: ProjectId | undefined, moment: string): ThreadKeeps => {
  const memory = useTool("memory") && projectId !== undefined
  const library = useTool("library") && projectId !== undefined
  const scope = scopeOf(projectId ?? null)
  const saved = useAtomValue(savedAtom(JSON.stringify({ scope, memory, library })))
  const refresh = useCallback(() => {
    if (memory) registry.refresh(memoriesAtom(scope))
  }, [memory, scope])
  useEffect(() => refresh(), [moment, refresh])
  return useMemo(() => ({ saved, byMessage: keptByMessage(saved), refresh }), [saved, refresh])
}
