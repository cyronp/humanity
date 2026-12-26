import { useAtomSet } from "@effect/atom-react"
import { cn } from "cn"
import { type ForgeIssue, type IssueList, type ProjectId, issueMessage } from "@humanity/contracts"
import { Exit } from "effect"
import { CircleDot, MessageSquare } from "lucide-react"
import { useEffect, useState } from "react"
import { InlineError } from "@/components/InlineError"
import { type InsertBlock, issueLabel } from "./blocks.ts"
import { Badge } from "@/components/ui/badge"
import {
  COMMAND_SURFACE,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { issueAtom, issuesAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"
import { formatTimeAgo } from "@/lib/elapsed"

type Loaded =
  | { readonly _tag: "Loading" }
  | { readonly _tag: "Loaded"; readonly list: IssueList }
  | { readonly _tag: "Failed"; readonly error: string }

export const issueKeywords = (issue: ForgeIssue): Array<string> => [
  `#${issue.number} ${issue.title}`,
  String(issue.number),
  issue.author,
  ...issue.labels,
]

export function IssuePicker({
  projectId,
  open,
  onOpenChange,
  onPick,
}: {
  readonly projectId: ProjectId
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly onPick: InsertBlock
}) {
  const loadIssues = useAtomSet(issuesAtom, { mode: "promiseExit" })
  const loadIssue = useAtomSet(issueAtom, { mode: "promiseExit" })
  const [loaded, setLoaded] = useState<Loaded>({ _tag: "Loading" })
  const [reading, setReading] = useState<number>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (!open) return
    let current = true
    void loadIssues({ payload: { projectId } }).then((exit) => {
      if (!current) return
      setLoaded(
        Exit.isSuccess(exit)
          ? { _tag: "Loaded", list: exit.value }
          : { _tag: "Failed", error: describeCause(exit.cause) },
      )
    })
    return () => {
      current = false
    }
  }, [loadIssues, open, projectId])

  const pick = async (issue: ForgeIssue) => {
    setReading(issue.number)
    setError(undefined)
    const exit = await loadIssue({ payload: { projectId, number: issue.number } })
    setReading(undefined)
    if (Exit.isFailure(exit)) {
      setError(describeCause(exit.cause))
      return
    }
    onPick(issueMessage(exit.value), issueLabel(exit.value))
    change(false)
  }

  const change = (next: boolean) => {
    if (!next) {
      setLoaded({ _tag: "Loading" })
      setError(undefined)
    }
    onOpenChange(next)
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className={cn("sm:max-w-xl", COMMAND_SURFACE)}>
        <DialogHeader className="px-3 pt-2.5 pb-1">
          <DialogTitle className="flex items-center gap-2">
            <CircleDot className="size-4 text-muted-foreground" />
            Add an issue
          </DialogTitle>
          <DialogDescription>
            Its description and comments go into your message, to edit before you send it.
          </DialogDescription>
        </DialogHeader>
        <Command>
          <CommandInput placeholder="Search open issues by title, number, label or author…" />
          <CommandList className="max-h-[min(26rem,60vh)]">
            {loaded._tag === "Loading" ? (
              <div className="flex items-center gap-2 px-2.5 py-2 text-2sm text-muted-foreground">
                <Spinner /> Reading the open issues…
              </div>
            ) : loaded._tag === "Failed" ? (
              <InlineError className="px-2.5 py-2 text-2sm">{loaded.error}</InlineError>
            ) : loaded.list.problem !== null ? (
              <p className="px-2.5 py-2 text-2sm text-muted-foreground">{loaded.list.problem}</p>
            ) : loaded.list.issues.length === 0 ? (
              <p className="px-2.5 py-2 text-2sm text-muted-foreground">No open issues.</p>
            ) : (
              <>
                <CommandEmpty>No open issue matches.</CommandEmpty>
                <CommandGroup>
                  {loaded.list.issues.map((issue) => (
                    <CommandItem
                      key={issue.number}
                      value={`issue ${issue.number}`}
                      keywords={issueKeywords(issue)}
                      disabled={reading !== undefined}
                      onSelect={() => void pick(issue)}
                      className="items-start"
                    >
                      {reading === issue.number ? (
                        <Spinner className="mt-0.5" />
                      ) : (
                        <CircleDot className="mt-0.5 text-success" />
                      )}
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="flex min-w-0 items-baseline gap-2">
                          <span className="truncate">{issue.title}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            #{issue.number}
                          </span>
                        </span>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                          <span>
                            {issue.author} · updated {formatTimeAgo(issue.updatedAt)}
                          </span>
                          {issue.commentCount > 0 && (
                            <span className="flex items-center gap-1">
                              <MessageSquare className="size-3" />
                              {issue.commentCount}
                            </span>
                          )}
                          {issue.labels.slice(0, 3).map((label) => (
                            <Badge key={label} variant="secondary" className="px-1 text-xs">
                              {label}
                            </Badge>
                          ))}
                        </span>
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </Command>
        {error !== undefined && (
          <InlineError className="px-3 py-2 text-2sm">The issue was not added: {error}</InlineError>
        )}
      </DialogContent>
    </Dialog>
  )
}
