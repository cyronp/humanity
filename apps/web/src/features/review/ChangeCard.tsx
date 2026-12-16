import { useAtomSet } from "@effect/atom-react"
import { isProtectedPath, type ProposedChange } from "@humanity/contracts"
import { countChanges, hunkHeader } from "@humanity/diff"
import { cn } from "cn"
import { Exit } from "effect"
import { Lock } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { ChangeCount } from "@/features/diff/FileDiffView"
import { FileTypeIcon } from "@/features/chat/FileTypeIcon"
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
import { DecisionCard, type DecisionLayout } from "./DecisionCard.tsx"
import { AsksAlwaysFlag } from "./RequestFlag.tsx"

export function ChangeCard({
  change,
  layout = "docked",
  pager,
  shortcuts = true,
}: {
  readonly change: ProposedChange
  readonly layout?: DecisionLayout
  readonly pager?: ReactNode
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

  const slash = change.filePath.lastIndexOf("/") + 1
  const created = change.kind === "create"
  const guarded = isProtectedPath(change.filePath)

  return (
    <DecisionCard
      label={`The agent wants to ${created ? "create" : "change"} ${change.filePath}`}
      data-change-id={change.id}
      layout={layout}
      prompt={created ? "Allow this new file?" : "Allow this change?"}
      kind={<span className="font-mono">{change.toolName}</span>}
      flag={guarded ? <AsksAlwaysFlag icon={Lock}>Protected path</AsksAlwaysFlag> : undefined}
      pager={pager}
      title={
        <span className="flex min-w-0 items-center gap-2">
          <FileTypeIcon path={change.filePath} />
          <span className="min-w-0 truncate font-mono text-sm" title={change.filePath}>
            <span className="text-muted-foreground">{change.filePath.slice(0, slash)}</span>
            <span className="font-medium">{change.filePath.slice(slash)}</span>
          </span>
          {created && (
            <span className="shrink-0 rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-medium text-success">
              New file
            </span>
          )}
        </span>
      }
      aside={<ChangeCount {...countChanges(change.hunks)} />}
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
            <p className="px-0.5 text-xs text-muted-foreground">
              Line comments go to the agent if you deny. If you allow, they wait in Source control,
              under Changes.
            </p>
          )}
          {error !== undefined && <ErrorNote title="The decision was not sent" message={error} />}
        </>
      }
    >
      {guarded && (
        <p className="px-4 pb-3 text-xs text-muted-foreground">
          Files like this one make things run (git hooks, agent and editor settings, MCP servers),
          so Auto mode doesn&apos;t cover them.
        </p>
      )}
      <div
        className={cn(
          "border-t bg-background",
          layout === "docked" && "max-h-[min(20rem,40svh)] overflow-y-auto scrollbar-thin",
        )}
      >
        {change.hunks.map((hunk, position) => (
          <div key={hunk.index} className={cn(position > 0 && "border-t border-dashed")}>
            {change.hunks.length > 1 && (
              <p className="bg-muted/40 px-3 py-1 font-mono text-[11px] text-muted-foreground">
                {hunkHeader(hunk)}
              </p>
            )}
            <HunkLines hunk={hunk} filePath={change.filePath} comments={lineComments} />
          </div>
        ))}
      </div>
    </DecisionCard>
  )
}
