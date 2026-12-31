import { useAtomValue } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import type { ComponentProps, MouseEvent, ReactNode } from "react"
import { GitHubIcon } from "@/features/github/GitHubIcon"
import { GitLabIcon } from "@/features/gitlab/GitLabIcon"
import { feedKey, publicationAtom, pullRequestFeedAtom } from "@/features/session/atoms"
import { requestGitView } from "@/features/session/panel/gitViewRequest"
import { PULL_REQUEST_STATE } from "@/features/session/panel/PullRequestHeading"
import { type ForgeLink, parseForgeLink, sameForgeItem } from "./chatLinks.ts"
import { useChatThread } from "./chatThread.ts"
import { ForgeDetails } from "./ForgeCard.tsx"
import { CHIP, INLINE_ICON, Lead, modified } from "./InlineAction.tsx"
import { LinkHover } from "./LinkHover.tsx"

export function ForgeMark({
  forge,
  className = INLINE_ICON,
}: {
  readonly forge: ForgeLink["forge"]
  readonly className?: string
}) {
  return forge === "github" ? (
    <GitHubIcon className={className} />
  ) : (
    <GitLabIcon className={className} />
  )
}

interface ForgeProps {
  readonly forge: ForgeLink
  readonly href: string
  readonly children: ReactNode
}

function OutsideLink({ className, ...props }: ComponentProps<"a">) {
  return (
    <a
      target="_blank"
      rel="noreferrer"
      className={cn(CHIP, "wrap-anywhere", className)}
      {...props}
    />
  )
}

export function ForgeAnchor(props: ForgeProps) {
  const session = useChatThread()
  if (props.forge.kind === "pull" && session !== null)
    return <ThreadPullRequest session={session} {...props} />
  return <PlainForgeLink {...props} />
}

function PlainForgeLink({ forge, href, children }: ForgeProps) {
  return (
    <LinkHover card={<ForgeDetails forge={forge} href={href} />}>
      <OutsideLink href={href}>
        <Lead>
          <ForgeMark forge={forge.forge} />
        </Lead>
        {children}
      </OutsideLink>
    </LinkHover>
  )
}

function ThreadPullRequest({ session, ...props }: ForgeProps & { readonly session: Session }) {
  const publication = useAtomValue(publicationAtom(session.id))
  if (!AsyncResult.isSuccess(publication)) return <PlainForgeLink {...props} />
  return <OwnPullRequest sessionId={session.id} branch={publication.value.branch} {...props} />
}

function OwnPullRequest({
  sessionId,
  branch,
  forge,
  href,
  children,
}: ForgeProps & { readonly sessionId: Session["id"]; readonly branch: string | null }) {
  const feed = useAtomValue(pullRequestFeedAtom(feedKey(sessionId, branch)))
  const pullRequest = AsyncResult.isSuccess(feed) ? feed.value.pullRequest : null
  const own = pullRequest === null ? undefined : parseForgeLink(pullRequest.url)
  if (pullRequest === null || own === undefined || !sameForgeItem(own, forge))
    return (
      <PlainForgeLink forge={forge} href={href}>
        {children}
      </PlainForgeLink>
    )
  const state = PULL_REQUEST_STATE[pullRequest.state]
  return (
    <LinkHover card={<ForgeDetails forge={forge} href={href} />}>
      <OutsideLink
        href={href}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          if (modified(event)) return
          if (requestGitView(sessionId, "pull-request")) event.preventDefault()
        }}
      >
        <Lead>
          <ForgeMark forge={forge.forge} />
        </Lead>
        {children}
        <span
          className={cn(
            "ml-1.5 inline-flex items-center gap-0.5 text-[0.85em] font-semibold no-underline",
            state.tone,
          )}
        >
          <state.Icon className="size-[1em]" strokeWidth={2.5} aria-hidden />
          {state.label}
        </span>
      </OutsideLink>
    </LinkHover>
  )
}
