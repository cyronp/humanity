import { useAtomValue } from "@effect/atom-react"
import type { Bookmark, BookmarkDraft, Session } from "@humanity/contracts"
import { Atom, AsyncResult } from "effect/reactivity"
import { bookmarksAtom } from "@/features/library/atoms"
import { useTool } from "@/features/workflow/useWorkflow"
import { registry } from "@/lib/registry"
import { bookmarksByMessage, type KeepKind } from "./keeping.ts"

/** Something the human is about to keep, shown as a card where it came from. */
export interface KeepRequest {
  readonly text: string
  readonly kind?: KeepKind
  /** The thread whose folder gets the rule. Without it, a rule is not offered. */
  readonly rule?: Pick<Session, "id" | "provider">
  /** The message a bookmark would point at. Without it, a bookmark is not offered. */
  readonly bookmark?: Omit<BookmarkDraft, "title" | "note"> & { readonly title: string }
}

/** A rule written since the app was opened. From then on it is only a line in the project's files. */
export interface WrittenRule {
  readonly rule: string
  readonly files: ReadonlyArray<string>
}

const openAtom = Atom.make<ReadonlyMap<string, KeepRequest>>(new Map()).pipe(Atom.keepAlive)
const writtenAtom = Atom.make<ReadonlyMap<string, WrittenRule>>(new Map()).pipe(Atom.keepAlive)

const change = <A>(
  atom: Atom.Writable<ReadonlyMap<string, A>>,
  place: string,
  value: A | undefined,
) => {
  const next = new Map(registry.get(atom))
  if (value === undefined) next.delete(place)
  else next.set(place, value)
  registry.set(atom, next)
}

/** Opens the card under a message, or at the end of a thread. */
export const openKeep = (place: string, request: KeepRequest): void => {
  change(writtenAtom, place, undefined)
  change(openAtom, place, request)
}
export const closeKeep = (place: string, written?: WrittenRule): void => {
  change(openAtom, place, undefined)
  change(writtenAtom, place, written)
}
export const useOpenKeep = (place: string): KeepRequest | undefined =>
  useAtomValue(openAtom).get(place)
export const useWrittenRule = (place: string): WrittenRule | undefined =>
  useAtomValue(writtenAtom).get(place)

/** Where the card of a whole thread opens, for what came from no message. */
export const threadPlace = (sessionId: string): string => `thread:${sessionId}`

const NONE: ReadonlyArray<Bookmark> = []

const byMessageAtom = Atom.family((shown: boolean) =>
  Atom.make((get) => {
    const bookmarks = shown ? get(bookmarksAtom) : undefined
    return bookmarksByMessage(
      bookmarks !== undefined && AsyncResult.isSuccess(bookmarks) ? bookmarks.value : NONE,
    )
  }),
)

export const useBookmarksOf = (messageId: string): ReadonlyArray<Bookmark> =>
  useAtomValue(byMessageAtom(useTool("library"))).get(messageId) ?? NONE
