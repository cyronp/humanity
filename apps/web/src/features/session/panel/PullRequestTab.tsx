import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { cn } from "cn"
import { Exit } from "effect"
import { useState } from "react"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { formatElapsed, useNow } from "@/lib/elapsed"
import { describeCause } from "@/lib/errors"
import {
  acceptsMessages,
  type BranchPublication,
  type Forge,
  type PullRequest,
  type PullRequestComment,
  type PullRequestFeed,
  type Session,
  forgeTerms,
  reviewCommentsMessage,
} from "@humanity/contracts"
import { ExternalLink, MessageSquarePlus, Reply } from "lucide-react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { AsyncView } from "@/components/AsyncView"
import { commentsLabel, type InsertBlock } from "@/features/chat/blocks"
import { Markdown } from "@/features/chat/Markdown"
import { useResolvedFile } from "@/features/chat/RichLinks"
import { requestOpenFile } from "@/features/files/openRequest"
import { PanelEmpty } from "@/components/PanelEmpty"
import { publicationAtom, replyPullRequestAtom } from "../atoms.ts"
import { CheckoutMovedNote } from "./CheckoutMovedNote.tsx"
import { FeedNote } from "./FeedNote.tsx"
import { checkoutMoved } from "./publication.ts"
import { PullRequestChecks } from "./PullRequestChecks.tsx"
import { PullRequestFiles } from "./PullRequestFiles.tsx"
import { PullRequestHeading } from "./PullRequestHeading.tsx"
import { usePullRequest, usePullRequestFeed } from "./usePullRequestFeed.ts"

type Insert = InsertBlock | undefined

export function PullRequestTab({
  session,
  onInsert,
}: {
  readonly session: Session
  readonly onInsert?: Insert
}) {
  const publication = useAtomValue(publicationAtom(session.id))
  return (
    <AsyncView result={publication} errorTitle="Could not read the branch">
      {(value) =>
        checkoutMoved(value) ? (
          <MovedPullRequest session={session} publication={value} />
        ) : value.forge === null ? (
          <PanelEmpty className="p-0">
            Pull requests need an origin on GitHub or a connected GitLab.
          </PanelEmpty>
        ) : (
          <Followed session={session} publication={value} forge={value.forge} onInsert={onInsert} />
        )
      }
    </AsyncView>
  )
}

function MovedPullRequest({
  session,
  publication,
}: {
  readonly session: Session
  readonly publication: BranchPublication
}) {
  const pullRequest = usePullRequest(session.id, publication.branch)
  if (pullRequest?.state !== "merged") {
    return <CheckoutMovedNote session={session} publication={publication} />
  }
  return (
    <div className="flex flex-col gap-4">
      <PullRequestHeading pullRequest={pullRequest} />
      {pullRequest.body.trim() !== "" && (
        <div className="text-2sm">
          <Markdown text={pullRequest.body} />
        </div>
      )}
      <p className="text-2sm text-muted-foreground">
        Merged into <code>{pullRequest.base}</code>. The checkout is on{" "}
        <code>{publication.checkedOut ?? "a detached HEAD"}</code> now.
      </p>
    </div>
  )
}

function Followed({
  session,
  publication,
  forge,
  onInsert,
}: {
  readonly session: Session
  readonly publication: BranchPublication
  readonly forge: Forge
  readonly onInsert: Insert
}) {
  const { branch } = publication
  const feed = usePullRequestFeed(session.id, branch)
  const terms = forgeTerms(forge)
  return (
    <AsyncView result={feed} errorTitle={`Could not load the ${terms.noun}`}>
      {(value) => (
        <div className="flex flex-col gap-4">
          <FeedNote feed={value} forge={forge} />
          {value.pullRequest !== null ? (
            <PullRequestView
              session={session}
              pullRequest={value.pullRequest}
              feed={value}
              onInsert={onInsert}
            />
          ) : (
            branch !== null &&
            value.fetchedAt !== null && (
              <PanelEmpty className="p-0">
                <p>
                  {branch === publication.defaultBranch ? (
                    <>
                      This thread works on <code>{branch}</code>, the default branch. Set up a
                      worktree to open a {terms.noun}.
                    </>
                  ) : (
                    <>
                      <code>{branch}</code> has no {terms.noun} yet.
                    </>
                  )}
                </p>
              </PanelEmpty>
            )
          )}
        </div>
      )}
    </AsyncView>
  )
}

function PullRequestView({
  session,
  pullRequest,
  feed,
  onInsert,
}: {
  readonly session: Session
  readonly pullRequest: PullRequest
  readonly feed: PullRequestFeed
  readonly onInsert: Insert
}) {
  return (
    <div className="flex flex-col gap-5">
      <PullRequestHeading pullRequest={pullRequest} />
      {pullRequest.body.trim() !== "" && (
        <div className="text-2sm">
          <Markdown text={pullRequest.body} />
        </div>
      )}
      <PullRequestChecks
        checks={feed.checks}
        forge={pullRequest.forge}
        sessionId={session.id}
        onInsert={acceptsMessages(session) ? onInsert : undefined}
      />
      <PullRequestFiles session={session} pullRequest={pullRequest} />
      <CommentsSection
        session={session}
        pullRequest={pullRequest}
        comments={feed.comments}
        onInsert={acceptsMessages(session) ? onInsert : undefined}
      />
    </div>
  )
}

function CommentsSection({
  session,
  pullRequest,
  comments,
  onInsert,
}: {
  readonly session: Session
  readonly pullRequest: PullRequest
  readonly comments: ReadonlyArray<PullRequestComment>
  readonly onInsert: Insert
}) {
  const withText = comments.filter((comment) => comment.body.trim() !== "")
  const add =
    onInsert === undefined
      ? undefined
      : (picked: ReadonlyArray<PullRequestComment>) =>
          onInsert(reviewCommentsMessage(pullRequest, picked), commentsLabel(picked))
  return (
    <section className="flex flex-col" aria-label="Comments">
      <h3 className="flex min-h-6 items-center gap-2 text-xs font-medium text-muted-foreground">
        Comments
        <span className="font-normal">
          {comments.length === 0 ? "No comments yet." : comments.length}
        </span>
        {add !== undefined && withText.length > 0 && (
          <Button variant="muted" size="xs" className="-mr-2 ml-auto" onClick={() => add(withText)}>
            Add all to my message
          </Button>
        )}
      </h3>
      <div className="flex flex-col">
        {comments.map((comment) => (
          <CommentEntry
            key={comment.id}
            session={session}
            comment={comment}
            canReply={pullRequest.state === "open" || pullRequest.state === "draft"}
            site={forgeTerms(pullRequest.forge).site}
            onAdd={
              add === undefined || comment.body.trim() === "" ? undefined : () => add([comment])
            }
          />
        ))}
      </div>
    </section>
  )
}

function CommentEntry({
  session,
  comment,
  onAdd,
  canReply,
  site,
}: {
  readonly session: Session
  readonly comment: PullRequestComment
  readonly onAdd: (() => void) | undefined
  readonly canReply: boolean
  readonly site: string
}) {
  const when = comment.createdAt === "" ? null : new Date(comment.createdAt)
  const now = useNow(60_000)
  const [replying, setReplying] = useState(false)
  return (
    <article className="group/comment flex flex-col gap-0.5 py-1.5 text-2sm">
      <header className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium">{comment.author}</span>
        {comment.kind === "inline" && comment.path !== null && (
          <CommentPath session={session} path={comment.path} line={comment.line} />
        )}
        {comment.kind === "review" && comment.reviewState !== null && (
          <span className="text-muted-foreground">
            {comment.reviewState.replaceAll("_", " ").toLowerCase()}
          </span>
        )}
        <span className="relative ml-auto flex shrink-0 items-center gap-2">
          {when !== null && (
            <time
              dateTime={comment.createdAt}
              title={when.toLocaleString()}
              className="text-muted-foreground tabular-nums"
            >
              {formatElapsed(now - when.getTime())}
            </time>
          )}
          <span
            className={cn(
              "absolute -inset-y-1 flex items-center gap-0.5 bg-background pl-2 opacity-0 transition-opacity group-hover/comment:opacity-100 has-focus-visible:opacity-100 pointer-coarse:static pointer-coarse:-my-1 pointer-coarse:pl-0 pointer-coarse:opacity-100",
              comment.url === null ? "-right-1.5" : "right-4",
            )}
          >
            {onAdd !== undefined && (
              <IconButton
                variant="ghost"
                size="icon-xs"
                label="Add this comment to my message"
                onClick={onAdd}
              >
                <MessageSquarePlus />
              </IconButton>
            )}
            {canReply && (
              <IconButton
                variant="ghost"
                size="icon-xs"
                label={`Reply on ${site}`}
                onClick={() => setReplying(true)}
              >
                <Reply />
              </IconButton>
            )}
          </span>
          {comment.url !== null && (
            <a
              href={comment.url}
              target="_blank"
              rel="noreferrer"
              className="text-muted-foreground hover:text-foreground"
              aria-label="Open this comment"
              title="Open this comment"
            >
              <ExternalLink className="size-3.5" />
            </a>
          )}
        </span>
      </header>
      {comment.body.trim() !== "" && <Markdown text={comment.body} />}
      {replying && (
        <ReplyBox
          session={session}
          comment={comment}
          site={site}
          onDone={() => setReplying(false)}
        />
      )}
    </article>
  )
}

function ReplyBox({
  session,
  comment,
  site,
  onDone,
}: {
  readonly session: Session
  readonly comment: PullRequestComment
  readonly site: string
  readonly onDone: () => void
}) {
  const reply = useAtomSet(replyPullRequestAtom, { mode: "promiseExit" })
  const [body, setBody] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const send = async () => {
    if (body.trim() === "") return
    setPending(true)
    setError(undefined)
    const exit = await reply({
      payload: { sessionId: session.id, commentId: comment.id, body: body.trim() },
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    onDone()
  }
  return (
    <div className="flex flex-col gap-2 bg-foreground/5 p-2 smooth-16 **:data-[slot=button]:rounded-full">
      <Textarea
        autoFocus
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onDone()
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) void send()
        }}
        placeholder={`Reply to ${comment.author}`}
        aria-label={`Reply to ${comment.author}`}
        className="min-h-16 border-0 bg-transparent px-1.5 focus-visible:ring-0 dark:bg-transparent"
      />
      {error !== undefined && <p className="text-2sm text-destructive">{error}</p>}
      <div className="flex items-center justify-end gap-2">
        <span className="mr-auto text-xs text-muted-foreground">
          {comment.kind === "inline" ? "Posted in its thread" : "Posted quoting it"}, under your{" "}
          {site} account.
        </span>
        <Button variant="ghost" size="xs" onClick={onDone}>
          Cancel
        </Button>
        <Button size="xs" disabled={pending || body.trim() === ""} onClick={() => void send()}>
          {pending && <Spinner />}
          Reply
        </Button>
      </div>
    </div>
  )
}

function CommentPath({
  session,
  path,
  line,
}: {
  readonly session: Session
  readonly path: string
  readonly line: number | null
}) {
  const resolved = useResolvedFile(session, path)
  const label = `${path}${line === null ? "" : `:${line}`}`
  if (resolved === undefined) {
    return <code className="min-w-0 truncate text-muted-foreground">{label}</code>
  }
  return (
    <button
      type="button"
      title={`Open ${label} in Files`}
      onClick={() => requestOpenFile(session.id, resolved, line)}
      className="min-w-0 truncate font-mono text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
    >
      {label}
    </button>
  )
}
