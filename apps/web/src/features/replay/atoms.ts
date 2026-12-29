import type { SessionId } from "@humanity/contracts"
import { dialogState } from "@/lib/dialogState"

export interface ReplayRequest {
  readonly sessionId: SessionId
  /** The entry to show first. */
  readonly entryId?: string | undefined
}

export const replayDialog = dialogState<ReplayRequest>()
export const openReplay = replayDialog.show
