import type { BookmarkDraft, ProjectId } from "@humanity/contracts"
import { dialogState } from "@/lib/dialogState"
import { HumanityClient, keys } from "@/lib/rpc"

export const bookmarksAtom = HumanityClient.query("Library.bookmarks", undefined, {
  reactivityKeys: [keys.bookmarks],
})
export const saveBookmarkAtom = HumanityClient.mutation("Library.saveBookmark")
export const removeBookmarkAtom = HumanityClient.mutation("Library.removeBookmark")

export const templatesAtom = HumanityClient.query("Library.templates", undefined, {
  reactivityKeys: [keys.templates],
})
export const saveTemplateAtom = HumanityClient.mutation("Library.saveTemplate")
export const removeTemplateAtom = HumanityClient.mutation("Library.removeTemplate")

export const bookmarksDialog = dialogState<{ readonly projectId: ProjectId | undefined }>()
export const bookmarkDialog = dialogState<BookmarkDraft>()

export interface TemplatesRequest {
  readonly projectId: ProjectId
  /** The message box that gets the text. */
  readonly composerKey: string
  /** What is written there now, offered as the text of a new template. */
  readonly draft: string
}

export const templatesDialog = dialogState<TemplatesRequest>()
