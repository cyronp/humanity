import { type WantedComment, wantComment } from "@/features/diff/wantedComment"
import { requestGitView } from "./gitViewRequest.ts"

export const showComment = (sessionId: string | undefined, wanted: WantedComment): void => {
  if (sessionId === undefined || !requestGitView(sessionId, "changes")) return
  wantComment(sessionId, wanted)
}
