import { forgeTerms, type PullRequestWatchUntil, type SessionId } from "@humanity/contracts"
import { GitBranch } from "lucide-react"
import { NowAction, NowLine } from "@/features/chat/NowLine"
import { GitHubIcon } from "@/features/github/GitHubIcon"
import { GitLabIcon } from "@/features/gitlab/GitLabIcon"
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
  const { forge, number } = pullRequest
  const Icon = forge === "github" ? GitHubIcon : forge === "gitlab" ? GitLabIcon : GitBranch
  const symbol = forge === undefined ? "#" : forgeTerms(forge).symbol
  return (
    <NowLine icon={<Icon />} title={`Watching ${symbol}${number}`} detail={WAITS_FOR[until]}>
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
