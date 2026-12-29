import type { SessionId } from "@humanity/contracts"
import { guestPanel } from "@/features/session/panel/guests"

export interface ReplayRequest {
  readonly sessionId: SessionId
  /** The entry to show first. */
  readonly entryId?: string | undefined
}

export const replayPanel = guestPanel<ReplayRequest>("replay")
export const openReplay = replayPanel.show
