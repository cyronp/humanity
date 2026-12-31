import type { SessionStatus } from "@humanity/contracts"
import { THREAD_STATE } from "@/features/session/ThreadStatus"

const CHILD_ATTENTION: Partial<Record<SessionStatus, string>> = {
  waiting_for_human: "A thread started from it needs input",
  error: "A thread started from it stopped with an error",
  running: "A thread started from it is working",
}

export const childAttentionLabel = (status: SessionStatus): string =>
  CHILD_ATTENTION[status] ?? THREAD_STATE[status].label
