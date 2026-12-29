import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Bookmark, BookmarkDraft, PromptTemplate, PromptTemplateDraft } from "../domain/Library.ts"
import { ProjectNotFound, SessionNotFound } from "../Errors.ts"

export const LibraryRpcs = RpcGroup.make(
  Rpc.make("Library.bookmarks", { success: Schema.Array(Bookmark) }),
  Rpc.make("Library.saveBookmark", {
    payload: { bookmark: BookmarkDraft },
    success: Bookmark,
    error: SessionNotFound,
  }),
  Rpc.make("Library.removeBookmark", { payload: { id: Schema.String } }),
  Rpc.make("Library.templates", { success: Schema.Array(PromptTemplate) }),
  Rpc.make("Library.saveTemplate", {
    payload: { template: PromptTemplateDraft },
    success: PromptTemplate,
    error: ProjectNotFound,
  }),
  Rpc.make("Library.removeTemplate", { payload: { id: Schema.String } }),
)
