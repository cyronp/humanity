import type { ProjectId } from "@humanity/contracts"
import { dialogState } from "@/lib/dialogState"

/** What the panel beside every page is about. It belongs to no thread, so it stays between them. */
export type AppPanelRequest =
  | { readonly kind: "activity"; readonly projectId?: ProjectId | undefined }
  | { readonly kind: "import"; readonly projectId?: string | undefined }

export const appPanel = dialogState<AppPanelRequest>()
