import { type PullRequest, type PullRequestState, forgeTerms } from "@humanity/contracts"
import { cn } from "cn"
import { Hint } from "@/components/Hint"
import {
  ExternalLink,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
} from "lucide-react"

export const PULL_REQUEST_STATE: Record<
  PullRequestState,
  {
    readonly label: string
    readonly Icon: typeof GitMerge
    readonly tone: string
  }
> = {
  open: {
    label: "Open",
    Icon: GitPullRequest,
    tone: "text-git-added",
  },
  draft: {
    label: "Draft",
    Icon: GitPullRequestDraft,
    tone: "text-git-draft",
  },
  merged: {
    label: "Merged",
    Icon: GitMerge,
    tone: "text-git-merged",
  },
  closed: {
    label: "Closed",
    Icon: GitPullRequestClosed,
    tone: "text-git-deleted",
  },
}

export function PullRequestHeading({ pullRequest }: { readonly pullRequest: PullRequest }) {
  const terms = forgeTerms(pullRequest.forge)
  const { Icon, label, tone } = PULL_REQUEST_STATE[pullRequest.state]
  return (
    <div className="flex items-start gap-2">
      <Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", tone)} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Hint label={`Open this ${terms.noun} on ${terms.site}`}>
          <a
            href={pullRequest.url}
            target="_blank"
            rel="noreferrer"
            className="text-sm font-medium underline-offset-2 hover:underline"
          >
            {pullRequest.title}{" "}
            <span className="font-normal text-muted-foreground">
              {terms.symbol}
              {pullRequest.number}
            </span>
            <ExternalLink className="ml-1 inline size-3 text-muted-foreground" />
          </a>
        </Hint>
        <p className="text-xs text-muted-foreground">
          {label} · <code>{pullRequest.head}</code> into <code>{pullRequest.base}</code> · by{" "}
          {pullRequest.author}
        </p>
      </div>
    </div>
  )
}
