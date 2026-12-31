import type { AttachmentKind } from "@humanity/contracts"
import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { type SetStateAction, useCallback, useState } from "react"
import type { DraftBlock } from "@/features/chat/blocks"
import type { UsedTemplate } from "@/features/library/blanks"
import { registry } from "@/lib/registry"

export interface StoredAttachment {
  readonly id: string
  readonly name: string
  readonly size: number
  readonly kind: AttachmentKind
  readonly data: string
}

export interface ComposerDraft {
  readonly text: string
  readonly chosen: ReadonlyArray<string>
  readonly attachments: ReadonlyArray<StoredAttachment>
  readonly blocks: ReadonlyArray<DraftBlock>
  readonly template?: UsedTemplate | undefined
}

export interface CommitDraft {
  readonly message: string
  readonly excludedPaths: ReadonlyArray<string>
}

export interface PullRequestDraft {
  readonly title: string | null
  readonly body: string
  readonly baseBranch: string | null
  readonly isDraft: boolean | null
}

const stashes = new Map<string, ComposerDraft>()
export const swapDraft = (sessionId: string, draft: ComposerDraft) => {
  const previous = stashes.get(sessionId)
  if (draft.text || draft.attachments.length || draft.blocks.length) stashes.set(sessionId, draft)
  else stashes.delete(sessionId)
  return previous ?? EMPTY_COMPOSER_DRAFT
}

export const EMPTY_COMPOSER_DRAFT: ComposerDraft = {
  text: "",
  chosen: [],
  attachments: [],
  blocks: [],
}
export const EMPTY_COMMIT_DRAFT: CommitDraft = { message: "", excludedPaths: [] }
export const EMPTY_PULL_REQUEST_DRAFT: PullRequestDraft = {
  title: null,
  body: "",
  baseBranch: null,
  isDraft: null,
}

const composerDraftAtom = Atom.family((_sessionId: string) =>
  Atom.make<ComposerDraft>(EMPTY_COMPOSER_DRAFT).pipe(Atom.keepAlive),
)
const commitDraftAtom = Atom.family((_sessionId: string) =>
  Atom.make<CommitDraft>(EMPTY_COMMIT_DRAFT).pipe(Atom.keepAlive),
)
const pullRequestDraftAtom = Atom.family((_sessionId: string) =>
  Atom.make<PullRequestDraft>(EMPTY_PULL_REQUEST_DRAFT).pipe(Atom.keepAlive),
)

const planNoteAtom = Atom.family((_confirmationId: string) => Atom.make("").pipe(Atom.keepAlive))

export const readComposerDraft = (sessionId: string): ComposerDraft =>
  registry.get(composerDraftAtom(sessionId))

export const useComposerDraft = (sessionId: string): ComposerDraft =>
  useAtomValue(composerDraftAtom(sessionId))

export const writeComposerDraft = (sessionId: string, draft: ComposerDraft): void =>
  registry.set(composerDraftAtom(sessionId), draft)

export const writeCommitDraft = (sessionId: string, draft: CommitDraft): void =>
  registry.set(commitDraftAtom(sessionId), draft)

export const isEmptyComposerDraft = (draft: ComposerDraft): boolean =>
  draft.text === "" && draft.attachments.length === 0 && draft.blocks.length === 0

export const clearSessionDrafts = (sessionId: string): void => {
  stashes.delete(sessionId)
  registry.set(composerDraftAtom(sessionId), EMPTY_COMPOSER_DRAFT)
  registry.set(commitDraftAtom(sessionId), EMPTY_COMMIT_DRAFT)
  registry.set(pullRequestDraftAtom(sessionId), EMPTY_PULL_REQUEST_DRAFT)
}

const useStoredDraft = <A>(
  family: (sessionId: string) => Atom.Writable<A>,
  sessionId: string,
): readonly [A, (next: SetStateAction<A>) => void] => {
  const [value, setValue] = useState(() => registry.get(family(sessionId)))
  const update = useCallback(
    (next: SetStateAction<A>) => {
      const atom = family(sessionId)
      const resolved =
        typeof next === "function" ? (next as (current: A) => A)(registry.get(atom)) : next
      registry.set(atom, resolved)
      setValue(resolved)
    },
    [family, sessionId],
  )
  return [value, update]
}

export const useCommitDraft = (
  sessionId: string,
): readonly [CommitDraft, (next: SetStateAction<CommitDraft>) => void] => {
  const atom = commitDraftAtom(sessionId)
  const update = useCallback(
    (next: SetStateAction<CommitDraft>) =>
      registry.set(atom, typeof next === "function" ? next(registry.get(atom)) : next),
    [atom],
  )
  return [useAtomValue(atom), update]
}

export const usePullRequestDraft = (sessionId: string) =>
  useStoredDraft(pullRequestDraftAtom, sessionId)

export const usePlanNote = (confirmationId: string) => useStoredDraft(planNoteAtom, confirmationId)

const hasComposerDraftAtom = Atom.family((sessionId: string) =>
  Atom.make((get) => !isEmptyComposerDraft(get(composerDraftAtom(sessionId)))),
)

export const useHasComposerDraft = (sessionId: string): boolean =>
  useAtomValue(hasComposerDraftAtom(sessionId))
