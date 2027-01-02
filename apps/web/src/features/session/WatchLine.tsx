import type { PullRequestWatchUntil, SessionId } from "@humanity/contracts"
import { Eye } from "lucide-react"
import { NowAction, NowLine } from "@/features/chat/NowLine"
import { useThreadTelemetry } from "@/features/telemetry/atoms"
import { useAction } from "@/lib/useAction"
import { stopWatchingAtom } from "./atoms.ts"
import { reportFailure } from "./threadFailure.ts"

const WAITS_FOR: Readonly<Record<PullRequestWatchUntil, string>> = {
  checks: "until its checks finish.",
  passed: "until its checks pass.",
  comments: "for new comments.",
  merged: "until it is merged.",
}

export function WatchLine({ sessionId }: { readonly sessionId: SessionId }) {
  const pullRequest = useThreadTelemetry(sessionId)?.pullRequest
  const stop = useAction(stopWatchingAtom)
  const until = pullRequest?.watchedUntil
  if (pullRequest == null || until === undefined) return null
  return (
    <NowLine icon={<Eye />} title={`Watching #${pullRequest.number}`} detail={WAITS_FOR[until]}>
      <NowAction
        disabled={stop.pending}
        onClick={() =>
          void stop
            .run({ payload: { sessionId } })
            .then((exit) => reportFailure(sessionId, "Still watching.", exit))
        }
      >
        Stop
      </NowAction>
    </NowLine>
  )
}
