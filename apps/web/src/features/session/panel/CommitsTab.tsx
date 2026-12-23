import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { cn } from "cn"
import { ChevronRight } from "lucide-react"
import { useState } from "react"
import { Spinner } from "@/components/ui/spinner"
import { FileDiffView } from "@/features/diff/FileDiffView"
import { requestOpenFile } from "@/features/files/openRequest"
import { describeCause } from "@/lib/errors"
import { useUiPreferences } from "@/lib/uiPreferences"
import {
  type BranchCommits,
  type CommitSummary,
  type Forge,
  type Session,
  plural,
  forgeTerms,
} from "@humanity/contracts"
import { GitCommitHorizontal } from "lucide-react"
import { AsyncView } from "@/components/AsyncView"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { ChangeCount } from "@/features/diff/FileDiffView"
import type { FileDiff } from "@humanity/contracts"
import { formatTimeAgo, useNow } from "@/lib/elapsed"
import { PanelEmpty } from "@/components/PanelEmpty"
import { commitDiffAtom, sessionCommitsAtom } from "../atoms.ts"
import { ForgeLink } from "./ForgeLink.tsx"
import { usePullRequest } from "./usePullRequestFeed.ts"

export function CommitsTab({
  session,
  forge,
}: {
  readonly session: Session
  readonly forge: Forge | null
}) {
  const commits = useAtomValue(sessionCommitsAtom(session.id))
  return (
    <AsyncView result={commits} errorTitle="Could not read the branch's commits">
      {(value) => <CommitList value={value} forge={forge} session={session} />}
    </AsyncView>
  )
}

function CommitList({
  value,
  forge,
  session,
}: {
  readonly session: Session
  readonly value: BranchCommits
  readonly forge: Forge | null
}) {
  const now = useNow(60_000)
  const pullRequest = usePullRequest(session.id, value.branch)
  const mergedIn =
    pullRequest?.state === "merged"
      ? `${forgeTerms(pullRequest.forge).symbol}${pullRequest.number}`
      : undefined
  if (value.commits.length === 0) {
    return (
      <PanelEmpty className="px-4">
        {value.base === null ? (
          "No commits yet."
        ) : (
          <>
            No commits on <code>{value.branch}</code> that <code>{value.base}</code> lacks yet.
          </>
        )}
      </PanelEmpty>
    )
  }
  return (
    <>
      <ul className="divide-y border-b">
        {value.commits.map((commit) => (
          <CommitRow
            key={commit.hash}
            commit={commit}
            forge={forge}
            now={now}
            session={session}
            mergedIn={mergedIn}
          />
        ))}
      </ul>
      {value.more && (
        <p className="px-4 py-2 text-2sm text-muted-foreground">
          Only the latest {value.commits.length} are listed.
        </p>
      )}
    </>
  )
}

type Loaded =
  | { readonly state: "loading" }
  | { readonly state: "failed"; readonly error: string }
  | { readonly state: "done"; readonly files: ReadonlyArray<FileDiff> }

export function CommitRow({
  commit,
  forge,
  now,
  session,
  mergedIn,
}: {
  readonly commit: CommitSummary
  readonly forge: Forge | null
  readonly now: number
  readonly session?: Session | undefined
  readonly mergedIn?: string | undefined
}) {
  const [expanded, setExpanded] = useState(false)
  const [loaded, setLoaded] = useState<Loaded>()
  const [openFiles, setOpenFiles] = useState<ReadonlySet<string>>(new Set())
  const load = useAtomSet(commitDiffAtom, { mode: "promiseExit" })
  const [{ diffLayout }] = useUiPreferences()
  const toggle = () => {
    if (session === undefined) return
    const next = !expanded
    setExpanded(next)
    if (!next || loaded?.state === "done") return
    setLoaded({ state: "loading" })
    void load({ payload: { sessionId: session.id, sha: commit.hash } }).then((exit) => {
      if (Exit.isSuccess(exit)) {
        setLoaded({ state: "done", files: exit.value })
        if (exit.value.length === 1 && exit.value[0] !== undefined) {
          setOpenFiles(new Set([exit.value[0].filePath]))
        }
      } else setLoaded({ state: "failed", error: describeCause(exit.cause) })
    })
  }
  return (
    <>
      <CommitLine
        commit={commit}
        forge={forge}
        now={now}
        mergedIn={mergedIn}
        expanded={expanded}
        onToggle={session === undefined ? undefined : toggle}
      />
      {expanded && (
        <li className="bg-muted/20">
          {loaded?.state === "loading" && (
            <p className="flex items-center gap-2 px-4 py-3 text-2sm text-muted-foreground">
              <Spinner /> Reading the commit…
            </p>
          )}
          {loaded?.state === "failed" && (
            <p className="px-4 py-3 text-2sm text-destructive">{loaded.error}</p>
          )}
          {loaded?.state === "done" &&
            loaded.files.map((file) => (
              <FileDiffView
                key={`${file.kind}:${file.filePath}`}
                file={file}
                flat
                open={openFiles.has(file.filePath)}
                onOpenChange={(open) =>
                  setOpenFiles((current) => {
                    const next = new Set(current)
                    if (open) next.add(file.filePath)
                    else next.delete(file.filePath)
                    return next
                  })
                }
                review={{ layout: diffLayout }}
                onOpenFile={
                  session === undefined
                    ? undefined
                    : (path, line) => requestOpenFile(session.id, path, line)
                }
              />
            ))}
        </li>
      )}
    </>
  )
}

function CommitLine({
  commit,
  forge,
  now,
  mergedIn,
  expanded,
  onToggle,
}: {
  readonly commit: CommitSummary
  readonly forge: Forge | null
  readonly now: number
  readonly mergedIn: string | undefined
  readonly expanded: boolean
  readonly onToggle: (() => void) | undefined
}) {
  const ago = formatTimeAgo(commit.committedAt, now)
  const site = forge === null ? "the remote" : forgeTerms(forge).site
  return (
    <li
      className={cn(
        "group/row flex items-start gap-2.5 px-4 py-2.5 hover:bg-muted/40",
        onToggle !== undefined && "cursor-pointer",
        expanded && "bg-muted/30",
      )}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a, button") !== null) return
        onToggle?.()
      }}
      onKeyDown={(event) => {
        if (onToggle !== undefined && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault()
          onToggle()
        }
      }}
      role={onToggle === undefined ? undefined : "button"}
      tabIndex={onToggle === undefined ? undefined : 0}
      aria-expanded={onToggle === undefined ? undefined : expanded}
      aria-label={onToggle === undefined ? undefined : `${commit.shortHash} ${commit.subject}`}
    >
      {onToggle === undefined ? (
        <GitCommitHorizontal className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      ) : (
        <ChevronRight
          className={cn(
            "mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform",
            expanded && "rotate-90",
          )}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-sm" title={commit.subject}>
          {commit.subject}
        </span>
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
          <code className="font-mono" title={commit.hash}>
            {commit.shortHash}
          </code>
          <Dot />
          <span className="flex min-w-0 items-center gap-1.5">
            <Avatar className="size-4 after:hidden">
              {commit.avatarUrl !== null && <AvatarImage src={commit.avatarUrl} alt="" />}
              <AvatarFallback className="text-2xs">
                {commit.author.trim().charAt(0).toUpperCase() || "?"}
              </AvatarFallback>
            </Avatar>
            <span className="truncate">{commit.author}</span>
          </span>
          {ago !== "" && (
            <>
              <Dot />
              <time dateTime={commit.committedAt}>{ago}</time>
            </>
          )}
          {commit.files > 0 && (
            <>
              <Dot />
              <span>{plural(commit.files, "file")} changed</span>
              <Dot />
              <ChangeCount added={commit.insertions} removed={commit.deletions} />
            </>
          )}
        </span>
      </div>
      {commit.url !== null ? (
        <ForgeLink
          url={commit.url}
          forge={forge}
          label={`Open ${commit.shortHash}`}
          className="opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
        />
      ) : mergedIn !== undefined ? (
        <Badge variant="outline" className="shrink-0 font-normal text-muted-foreground">
          merged in {mergedIn}
        </Badge>
      ) : (
        !commit.pushed && (
          <Badge
            variant="outline"
            className="shrink-0 font-normal text-muted-foreground"
            title={`Not on ${site} until it's pushed`}
          >
            not pushed
          </Badge>
        )
      )}
    </li>
  )
}

function Dot() {
  return (
    <span aria-hidden className="text-muted-foreground">
      ·
    </span>
  )
}
