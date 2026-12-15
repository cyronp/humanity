import type { SessionId } from "@humanity/contracts"
import { Atom } from "effect/reactivity"
import { HumanityClient, keys } from "@/lib/rpc"
import { THREAD_IDLE_TTL } from "@/features/session/atoms"

export const fileListAtom = Atom.family((sessionId: SessionId) =>
  HumanityClient.query(
    "Files.list",
    { sessionId },
    { reactivityKeys: [keys.files(sessionId)] },
  ).pipe(Atom.setIdleTTL(THREAD_IDLE_TTL)),
)

export const readFileAtom = HumanityClient.mutation("Files.read")
export const fileVersionsAtom = HumanityClient.mutation("Files.versions")
export const writeFileAtom = HumanityClient.mutation("Files.write")
export const fileGitStateAtom = HumanityClient.mutation("Files.gitState")

export const editorPreferencesAtom = HumanityClient.query("Preferences.getEditor", undefined, {
  reactivityKeys: [keys.preferences],
})
export const setEditorPreferencesAtom = HumanityClient.mutation("Preferences.setEditor")
export const searchFilesAtom = HumanityClient.mutation("Files.search")
export const createEntryAtom = HumanityClient.mutation("Files.create")
export const renameEntryAtom = HumanityClient.mutation("Files.rename")
export const deleteEntriesAtom = HumanityClient.mutation("Files.delete")
export const discardChangesAtom = HumanityClient.mutation("Files.discard")
export const replaceInFilesAtom = HumanityClient.mutation("Files.replace")
