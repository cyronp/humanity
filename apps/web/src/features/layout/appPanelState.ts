import type { ProjectId } from "@humanity/contracts"
import { dialogState } from "@/lib/dialogState"

/** What the panel beside every page is about. It belongs to no thread, so it stays between them. */
export type AppPanelRequest =
  | { readonly kind: "activity"; readonly projectId?: ProjectId | undefined }
  | { readonly kind: "import"; readonly projectId?: string | undefined }
  | { readonly kind: "bookmarks"; readonly projectId?: string | undefined }
  | {
      readonly kind: "merge"
      readonly projectId?: ProjectId | undefined
      /** The branches picked to begin with. */
      readonly branches?: ReadonlyArray<string> | undefined
      /** Whether it was opened from the activity map, to go back to it. */
      readonly fromMap?: boolean | undefined
    }

export const appPanel = dialogState<AppPanelRequest>()
