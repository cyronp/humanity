import { useAtomSet } from "@effect/atom-react"
import { isProtectedPath, type ProposedChange } from "@humanity/contracts"
import { countChanges, hunkHeader } from "@humanity/diff"
import { cn } from "cn"
import { Exit } from "effect"
import { Lock } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { ChangeCount } from "@/features/diff/FileDiffView"
import { HunkLines, type LineComments } from "@/features/diff/HunkView"
import {
  formatReviewComments,
  pendingChangeKey,
  reviewComments,
  useReviewComments,
} from "@/features/diff/reviewComments"
import { decideChangeAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"
import { DecisionActions, type Verdict } from "./DecisionActions.tsx"
import { DecisionCard } from "./DecisionCard.tsx"
import { AsksAlwaysFlag } from "./RequestFlag.tsx"

export function ChangeCard({
  change,
  pager,
  shelf,
  shortcuts = true,
}: {
  readonly change: ProposedChange
  readonly pager?: ReactNode
  readonly shelf?: ReactNode
  readonly shortcuts?: boolean
}) {
  const decide = useAtomSet(decideChangeAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string>()
  const key = pendingChangeKey(change.id)
  const comments = useReviewComments(key)
  const store = useMemo(() => reviewComments(key), [key])
  const lineComments = useMemo(
    (): LineComments => ({
      list: comments,
      add: store.add,
      update: store.update,
      remove: store.remove,
    }),
    [comments, store],
  )

  const submit = async (verdict: Verdict) => {
    if (pending) return
    setPending(true)
    setError(undefined)
    const denied = verdict.decision === "deny"
    const comment =
      denied && comments.length > 0
        ? [
            verdict.comment,
            formatReviewComments(
              comments,
              `My comments on this change to ${change.filePath} (${comments.length}):`,
            ),
          ]
            .filter((part) => part !== undefined)
            .join("\n\n")
        : verdict.comment
    const exit = await decide({
      payload: {
        changeId: change.id,
        decision: verdict.decision,
        ...(comment === undefined ? {} : { comment }),
        ...(verdict.allowForSession === undefined ? {} : { allowForSession: true as const }),
      },
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    if (!denied && comments.length > 0) reviewComments(change.sessionId).addAll(comments)
    store.clear()
  }

  const created = change.kind === "create"
  const guarded = isProtectedPath(change.filePath)

  return (
    <DecisionCard
      label={`The agent wants to ${created ? "create" : "change"} ${change.filePath}`}
      data-change-id={change.id}
      prompt={created ? "Allow this new file?" : "Allow this change?"}
      flag={
        guarded ? (
          <AsksAlwaysFlag
            icon={Lock}
            why="Files like this one make things run (git hooks, agent and editor settings, MCP servers), so Auto mode doesn't cover them."
          />
        ) : undefined
      }
      pager={pager}
      shelf={shelf}
      detail={
        <>
          <span className="font-mono text-xs">{change.filePath}</span>
          <span className="ml-2 whitespace-nowrap">
            <ChangeCount {...countChanges(change.hunks)} />
          </span>
        </>
      }
      footer={
        <>
          <DecisionActions
            toolName={change.toolName}
            pending={pending}
            onDecide={(verdict) => void submit(verdict)}
            lineComments={comments.length}
            shortcuts={shortcuts}
            guard={guarded ? "always-asks" : undefined}
          />
          {comments.length > 0 && (
            <p className="px-3.75 pt-1 pb-1.5 text-2sm text-muted-foreground">
              Line comments go to the agent if you deny. If you allow, they wait in Source control,
              under Changes.
            </p>
          )}
          {error !== undefined && <ErrorNote title="The decision was not sent" message={error} />}
        </>
      }
    >
      {change.hunks.map((hunk, position) => (
        <div
          key={hunk.index}
          className={cn("py-1.5", position > 0 && "border-t border-border/60 border-dashed")}
        >
          {change.hunks.length > 1 && (
            <p className="px-3.5 pt-0.5 pb-1.5 font-mono text-xs text-muted-foreground">
              {hunkHeader(hunk)}
            </p>
          )}
          <HunkLines hunk={hunk} filePath={change.filePath} comments={lineComments} />
        </div>
      ))}
    </DecisionCard>
  )
}
