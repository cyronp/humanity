import type { BugReport, BugReportField, SessionId } from "@humanity/contracts"
import { guestPanel } from "@/features/session/panel/guests"

export interface BugReportRequest {
  readonly sessionId: SessionId
  readonly from: Partial<Record<BugReportField, string>> & { readonly title: string }
  readonly screenshot?: File | undefined
  /** What was written so far, when it is opened again. */
  readonly draft?: BugReport | undefined
}

export const bugReportPanel = guestPanel<BugReportRequest>("bug")
