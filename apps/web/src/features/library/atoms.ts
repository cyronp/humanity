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
