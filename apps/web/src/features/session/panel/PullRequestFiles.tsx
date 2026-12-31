import { useAtomSet } from "@effect/atom-react"
import {
  type PullRequest,
  type PullRequestFiles as Files,
  type ReviewVerdict,
  type Session,
  plural,
  forgeTerms,
} from "@humanity/contracts"
import { Exit } from "effect"
import { ChevronDown, MessageSquareText, RefreshCw } from "lucide-react"
import { useMemo, useState } from "react"
import { Hint, Hinted } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Spinner } from "@/components/ui/spinner"
import { FileDiffView } from "@/features/diff/FileDiffView"
import type { LineComments } from "@/features/diff/HunkView"
import { reviewComments, staleComments, useReviewComments } from "@/features/diff/reviewComments"
import { describeCause } from "@/lib/errors"
import { IconButton } from "@/components/IconButton"
import { pullRequestFilesAtom, reviewPullRequestAtom } from "../atoms.ts"
import {
  reviewBlocker,
  reviewCommentsKey,
  toReviewPayload,
  VERDICT_LABELS,
  verdictsFor,
} from "./pullRequestReview.ts"
import { useAction } from "@/lib/useAction"

export function PullRequestFiles({
  session,
  pullRequest,
}: {
  readonly session: Session
  readonly pullRequest: PullRequest
}) {
  const { run: load, error, setError, pending: loading } = useAction(pullRequestFilesAtom)
  const post = useAtomSet(reviewPullRequestAtom, { mode: "promiseExit" })
  const terms = forgeTerms(pullRequest.forge)
  const key = reviewCommentsKey(session.id, pullRequest.number)
  const comments = useReviewComments(key)
  const store = useMemo(() => reviewComments(key), [key])
  const [open, setOpen] = useState(false)
  const [loaded, setLoaded] = useState<Files>()
  const [summary, setSummary] = useState("")
  const [verdict, setVerdict] = useState<ReviewVerdict>("comment")
  const [posting, setPosting] = useState(false)
  const [posted, setPosted] = useState<string>()
  const [openFiles, setOpenFiles] = useState<ReadonlySet<string>>(new Set())

  const lineComments = useMemo(
    (): LineComments => ({
      list: comments,
      add: store.add,
      update: store.update,
      remove: store.remove,
    }),
    [comments, store],
  )

  const reload = async () => {
    const exit = await load({ payload: { sessionId: session.id } })
    if (Exit.isFailure(exit)) return
    setLoaded(exit.value)
  }

  const toggle = () => {
    const next = !open
    setOpen(next)
    if (next && loaded === undefined && !loading) void reload()
  }

  const submit = async () => {
    if (loaded === undefined) return
    setPosting(true)
    setError(undefined)
    const exit = await post({
      payload: {
        sessionId: session.id,
        review: toReviewPayload(loaded.headSha, summary, comments, verdict),
      },
    })
    setPosting(false)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    setPosted(
      verdict === "approve"
        ? `Approved ${terms.symbol}${pullRequest.number}.`
        : verdict === "request_changes"
          ? `Requested changes on ${terms.symbol}${pullRequest.number}.`
          : `Posted ${plural(comments.length, "comment")} on ${terms.symbol}${pullRequest.number}.`,
    )
    setSummary("")
    setVerdict("comment")
    store.clear()
  }

  const files = loaded?.files ?? []
  const stale = staleComments(files, comments)
  const moved = loaded !== undefined && loaded.headSha !== pullRequest.headSha
  const blocker = reviewBlocker(verdict, summary, comments.length)
  const live = pullRequest.state === "open" || pullRequest.state === "draft"

  return (
    <section className="flex flex-col gap-2" aria-label="Files changed">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2.25 h-6 gap-1.5 px-2 text-xs font-medium text-muted-foreground"
          aria-expanded={open}
          onClick={toggle}
        >
          Files changed
          {loaded !== undefined && <span className="font-normal">{files.length}</span>}
          <ChevronDown className={open ? "" : "-rotate-90"} />
        </Button>
        {open && (
          <IconButton
            variant="ghost"
            size="icon-xs"
            className="ml-auto"
            label="Reload the files"
            disabled={loading}
            onClick={() => void reload()}
          >
            {loading ? <Spinner /> : <RefreshCw />}
          </IconButton>
        )}
      </div>
      {posted !== undefined && <p className="text-2sm text-success">{posted}</p>}
      {error !== undefined && <p className="text-2sm text-destructive">{error}</p>}
      {live && (comments.length > 0 || (open && loaded !== undefined && !moved)) && (
        <div className="flex flex-col gap-2.5 bg-foreground/5 p-3 text-2sm smooth-16 **:data-[slot=button]:rounded-full">
          <p className="flex items-center gap-2">
            <MessageSquareText className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              {comments.length === 0
                ? "Your review"
                : `${plural(comments.length, "comment")} for a review`}
              {stale.size > 0 && loaded !== undefined && (
                <span className="text-muted-foreground">
                  {" "}
                  · {stale.size} on line{stale.size === 1 ? "" : "s"} the {terms.noun} no longer
                  changes
                </span>
              )}
            </span>
          </p>
          <Input
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            placeholder={verdict === "request_changes" ? "What should change" : "Optional summary"}
            aria-label="Review summary"
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <ToggleGroup
              type="single"
              value={verdict}
              onValueChange={(value) => {
                const picked = verdictsFor(pullRequest.forge).find((each) => each === value)
                if (picked !== undefined) setVerdict(picked)
              }}
              aria-label="Review verdict"
              className="mr-auto"
            >
              {verdictsFor(pullRequest.forge).map((each) => (
                <ToggleGroupItem key={each} value={each} size="sm" className="h-6 px-2 text-xs">
                  {VERDICT_LABELS[each]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {comments.length > 0 && (
              <Button variant="ghost" size="xs" onClick={store.clear}>
                Discard
              </Button>
            )}
            <Hinted hint={blocker ?? null}>
              <Hint label={`Post on ${terms.site} as you`}>
                <Button
                  size="xs"
                  variant={verdict === "request_changes" ? "destructive" : "default"}
                  disabled={
                    posting ||
                    loaded === undefined ||
                    moved ||
                    stale.size > 0 ||
                    blocker !== undefined
                  }
                  onClick={() => void submit()}
                >
                  {posting && <Spinner />}
                  {verdict === "comment" ? "Post as a review" : VERDICT_LABELS[verdict]}
                </Button>
              </Hint>
            </Hinted>
          </div>
        </div>
      )}
      {open &&
        (moved ? (
          <p className="text-2sm text-warning">
            The {terms.noun} has new commits since these files were read. Reload them before
            posting.
          </p>
        ) : loaded === undefined ? null : files.length === 0 ? (
          <p className="text-2sm text-muted-foreground">The {terms.noun} changes no files.</p>
        ) : (
          <div className="-mx-3.5 flex flex-col border-t border-border/60">
            {files.map((file) => {
              const fileKey = `${file.kind}:${file.filePath}`
              return (
                <FileDiffView
                  key={fileKey}
                  file={file}
                  flat
                  comments={live ? lineComments : undefined}
                  open={openFiles.has(fileKey)}
                  onOpenChange={(next) =>
                    setOpenFiles((current) => {
                      const updated = new Set(current)
                      if (next) updated.add(fileKey)
                      else updated.delete(fileKey)
                      return updated
                    })
                  }
                />
              )
            })}
          </div>
        ))}
    </section>
  )
}
