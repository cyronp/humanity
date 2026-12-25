import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  type BranchPublication,
  type PullRequest,
  type PullRequestCheck,
  type PullRequestFeed,
  type Session,
  forgeTerms,
  plural,
} from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { FolderTree, GitBranch, GitPullRequestArrow, Globe, StickyNote, X } from "lucide-react"
import {
  type ComponentProps,
  type CSSProperties,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import { ResizeHandle } from "@/components/ResizeHandle"
import { useStoredWidth } from "@/lib/resize"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { BrowserView } from "@/features/browser/BrowserView"
import { usePageErrorCount } from "@/features/browser/pageErrors"
import type { CaptureTarget } from "@/features/browser/BrowserView"
import type { BrowserState } from "@/features/browser/useBrowser"
import type { InsertBlock } from "@/features/chat/blocks"
import { useWidePanel } from "@/features/layout/panelWidth"
import { copyToClipboard } from "@/lib/clipboard"
import { IconButton } from "@/components/IconButton"
import {
  publicationAtom,
  refreshPullRequestAtom,
  sessionCommitsAtom,
  sessionDiffAtom,
} from "../atoms.ts"
import { ChecksBar } from "../ChecksBar.tsx"
import { ChecksButton } from "../ChecksButton.tsx"
import { SyncButton } from "../SyncButton.tsx"
import { CHECK_ICON, ChecksTab } from "./ChecksTab.tsx"
import { CommitsTab } from "./CommitsTab.tsx"
import { useIsWide } from "@/lib/useIsWide"
import { DiffTab } from "./DiffTab.tsx"
import { MoreMenu } from "./MoreMenu.tsx"
import { OpenPullRequestPage } from "./OpenPullRequestPage.tsx"
import { OverviewTab } from "./OverviewTab.tsx"
import { PaneFooter, PaneHeader, PaneWell } from "./Pane.tsx"
import { CommitBar, type PanelError, PrimaryAction } from "./PrimaryAction.tsx"
import { footerNote, primaryAction, summarizeChecks } from "./publication.ts"
import { PULL_REQUEST_STATE } from "./PullRequestHeading.tsx"
import {
  GIT_VIEW_LABELS,
  GIT_VIEWS,
  type GitView,
  readStoredGitView,
  SHELF_LABELS,
  SHELF_TOOLS,
  type ShelfState,
  type ShelfTool,
  shelfBadges,
  storeGitView,
} from "./shelf.ts"
import { usePullRequest, usePullRequestFeed } from "./usePullRequestFeed.ts"
import { onGitViewRequest } from "./gitViewRequest.ts"

const FilesPanel = lazy(() => import("@/features/files/FilesPanel"))
const NotesPanel = lazy(() => import("@/features/notes/NotesPanel"))

const ICONS: Readonly<Record<ShelfTool, ReactNode>> = {
  files: <FolderTree />,
  git: <GitPullRequestArrow />,
  browser: <Globe />,
  notes: <StickyNote />,
}

export function ToolRail({
  session,
  shelf,
  browserUnseen,
  onSelect,
  onSplit,
}: {
  readonly session: Session
  readonly shelf: ShelfState
  readonly browserUnseen: boolean
  readonly onSelect: (tool: ShelfTool) => void
  readonly onSplit?: ((tool: ShelfTool) => void) | undefined
}) {
  const diff = useAtomValue(sessionDiffAtom(session.id))
  const publication = useAtomValue(publicationAtom(session.id))
  const refreshDiff = useAtomRefresh(sessionDiffAtom(session.id))
  const refreshPublication = useAtomRefresh(publicationAtom(session.id))

  useEffect(() => {
    refreshDiff()
    refreshPublication()
  }, [session.status, session.branch, refreshDiff, refreshPublication])

  const pageErrors = usePageErrorCount(session.id)
  const badges = {
    ...shelfBadges(
      AsyncResult.isSuccess(diff) ? diff.value : undefined,
      AsyncResult.isSuccess(publication) ? publication.value : undefined,
    ),
    ...(pageErrors === 0
      ? {}
      : { browser: { count: pageErrors, label: plural(pageErrors, "console error") } }),
  }

  return (
    <>
      {SHELF_TOOLS.map((tool) => {
        const active = shelf.open && (shelf.tool === tool || shelf.split === tool)
        const badge = badges[tool]
        const dot = tool === "browser" && browserUnseen
        return (
          <RailButton
            key={tool}
            label={SHELF_LABELS[tool]}
            active={active}
            onClick={(event) => {
              if (event.altKey && onSplit !== undefined) onSplit(tool)
              else onSelect(tool)
            }}
            tooltip={
              <>
                {dot
                  ? `${SHELF_LABELS[tool]} (a new address)`
                  : badge === undefined
                    ? SHELF_LABELS[tool]
                    : `${SHELF_LABELS[tool]} (${badge.label})`}
                {onSplit !== undefined && !active && (
                  <span className="block text-xs opacity-70">Alt+click to open beside</span>
                )}
              </>
            }
          >
            {ICONS[tool]}
            {badge !== undefined && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full border bg-background px-1 text-2xs leading-none font-medium text-foreground tabular-nums">
                {badge.count > 99 ? "99+" : badge.count}
              </span>
            )}
            {dot && (
              <span
                aria-hidden="true"
                className="absolute top-0.5 right-0.5 size-2 rounded-full bg-primary ring-2 ring-(--tray)"
              />
            )}
          </RailButton>
        )
      })}
    </>
  )
}

export function RailButton({
  active,
  className,
  ...props
}: Omit<ComponentProps<typeof IconButton>, "variant" | "size" | "side"> & {
  readonly active: boolean
}) {
  return (
    <IconButton
      variant="ghost"
      size="icon"
      side="left"
      aria-pressed={active}
      className={cn(
        "relative smooth-11! [&_svg]:size-[1.125rem]",
        active
          ? "bg-selected text-foreground hover:bg-selected dark:hover:bg-selected"
          : "text-muted-foreground",
        className,
      )}
      {...props}
    />
  )
}

const RETAINED_BROWSER =
  "pointer-events-none fixed top-0 left-[-200vw] flex h-dvh w-[min(55vw,60rem)] flex-col"

export function ToolPanel({
  session,
  activity,
  tool,
  split,
  visible,
  browser,
  onReference,
  onCapture,
}: {
  readonly session: Session
  readonly activity: number
  readonly tool: ShelfTool
  readonly split?: ShelfTool | undefined
  readonly visible: boolean
  readonly browser: BrowserState
  readonly onReference?: ((reference: string) => void) | undefined
  readonly onCapture?: CaptureTarget | undefined
}) {
  const panes = split === undefined || split === tool ? [tool] : [tool, split]
  const browserPane = panes.indexOf("browser")
  const browserShown = visible && browserPane !== -1
  const [splitWidth, setSplitWidth] = useStoredWidth("humanity.splitWidth")
  const row = useRef<HTMLDivElement>(null)
  const firstPane = useRef<HTMLDivElement>(null)
  const [browserKept, setBrowserKept] = useState(browserShown)
  if (browserShown && !browserKept) setBrowserKept(true)
  useWidePanel(visible && panes.length > 1)
  const [openFiles, setOpenFiles] = useState<ReadonlySet<string>>(new Set())
  const setFileOpen = (key: string, open: boolean) =>
    setOpenFiles((current) => {
      const next = new Set(current)
      if (open) next.add(key)
      else next.delete(key)
      return next
    })
  const paneStyle = (index: number): CSSProperties =>
    panes.length === 1
      ? { order: 0 }
      : index === 0
        ? {
            order: 0,
            flex: splitWidth === null ? "1 1 0%" : `0 0 ${splitWidth}px`,
          }
        : { order: 2, flex: "1 1 0%" }
  const paneClass = cn("relative flex min-h-0 min-w-0 flex-col", panes.length === 1 && "flex-1")
  const content = (pane: ShelfTool) => (
    <>
      {pane === "files" && (
        <Suspense fallback={null}>
          <FilesPanel session={session} activity={activity} onReference={onReference} />
        </Suspense>
      )}
      {pane === "notes" && (
        <Suspense fallback={null}>
          <NotesPanel session={session} />
        </Suspense>
      )}
      {pane === "git" && (
        <GitPanel
          session={session}
          activity={activity}
          onReference={onReference}
          onInsert={onCapture?.block}
          openFiles={openFiles}
          onFileOpenChange={setFileOpen}
        />
      )}
    </>
  )
  const divider =
    panes.length > 1 ? (
      <ResizeHandle
        edge="end"
        label="Resize the two tools"
        value={splitWidth ?? undefined}
        min={SPLIT_MIN_WIDTH}
        max={() => (row.current?.clientWidth ?? 0) - SPLIT_MIN_WIDTH}
        measure={() => firstPane.current?.offsetWidth ?? SPLIT_MIN_WIDTH}
        onResize={setSplitWidth}
        onReset={() => setSplitWidth(null)}
        className="inset-y-4 -right-1.5"
      />
    ) : null
  return (
    <div ref={row} className="flex min-h-0 flex-1 gap-1">
      {visible &&
        panes.map((pane, index) =>
          pane === "browser" ? null : (
            <div
              key={pane}
              ref={index === 0 ? firstPane : undefined}
              className={paneClass}
              style={paneStyle(index)}
              data-shelf-pane={pane}
            >
              {content(pane)}
              {index === 0 && divider}
            </div>
          ),
        )}
      {browserKept && (
        <div
          ref={browserShown && browserPane === 0 ? firstPane : undefined}
          className={browserShown ? paneClass : RETAINED_BROWSER}
          style={browserShown ? paneStyle(browserPane) : undefined}
          inert={!browserShown}
          aria-hidden={browserShown ? undefined : true}
          data-shelf-pane="browser"
        >
          <BrowserView browser={browser} visible={browserShown} onCapture={onCapture} />
          {browserShown && browserPane === 0 && divider}
        </div>
      )}
    </div>
  )
}

const SPLIT_MIN_WIDTH = 280
const REVIEW_SPLIT_MIN_WIDTH = 880

function GitPanel({
  session,
  activity,
  onReference,
  onInsert,
  openFiles,
  onFileOpenChange,
}: {
  readonly session: Session
  readonly activity: number
  readonly onInsert?: InsertBlock | undefined
  readonly onReference?: ((reference: string) => void) | undefined
  readonly openFiles: ReadonlySet<string>
  readonly onFileOpenChange: (key: string, open: boolean) => void
}) {
  const publication = useAtomValue(publicationAtom(session.id))
  const refreshDiff = useAtomRefresh(sessionDiffAtom(session.id))
  const refreshCommits = useAtomRefresh(sessionCommitsAtom(session.id))
  const refreshPublication = useAtomRefresh(publicationAtom(session.id))
  const refreshPullRequest = useAtomSet(refreshPullRequestAtom)

  useEffect(() => {
    refreshDiff()
    refreshCommits()
    refreshPublication()
  }, [activity, session.branch, refreshDiff, refreshCommits, refreshPublication])

  const refresh = () => {
    refreshDiff()
    refreshCommits()
    refreshPublication()
    refreshPullRequest({ payload: { sessionId: session.id } })
  }

  const branch = AsyncResult.isSuccess(publication) ? publication.value : undefined
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<PanelError>()
  const [view, setView] = useState<GitView>(readStoredGitView)
  useEffect(() => onGitViewRequest(setView), [])
  const body = {
    session,
    error,
    onError: setError,
    stored: view,
    onStoredChange: setView,
    onReference,
    onInsert,
    openFiles,
    onFileOpenChange,
    onOpenPullRequest: () => setOpening(true),
    heading:
      branch === undefined ? (
        <BranchName name={session.branch} />
      ) : (
        <PanelHeading session={session} publication={branch} />
      ),
    actions: (
      <>
        <ChecksButton session={session} />
        <SyncButton session={session} />
        {branch === undefined ? (
          <MoreMenu session={session} pullRequest={null} onError={setError} onRefresh={refresh} />
        ) : (
          <FollowedMoreMenu
            session={session}
            publication={branch}
            onError={setError}
            onRefresh={refresh}
          />
        )}
      </>
    ),
  }

  if (opening && branch?.forge != null && branch.branch !== null) {
    return (
      <OpenPullRequestPage
        session={session}
        publication={branch}
        forge={branch.forge}
        branch={branch.branch}
        onBack={() => setOpening(false)}
      />
    )
  }

  return (
    <>
      {branch === undefined ? (
        <GitBody {...body} publication={undefined} feed={undefined} />
      ) : (
        <FollowedGitBody {...body} publication={branch} />
      )}
    </>
  )
}

interface GitBodyProps {
  readonly session: Session
  readonly error: PanelError | undefined
  readonly onError: (error: PanelError | undefined) => void
  readonly stored: GitView
  readonly onStoredChange: (view: GitView) => void
  readonly onInsert?: InsertBlock | undefined
  readonly onReference?: ((reference: string) => void) | undefined
  readonly openFiles: ReadonlySet<string>
  readonly onFileOpenChange: (key: string, open: boolean) => void
  readonly onOpenPullRequest: () => void
  readonly heading: ReactNode
  readonly actions: ReactNode
}

function FollowedGitBody(props: GitBodyProps & { readonly publication: BranchPublication }) {
  const feed = usePullRequestFeed(props.session.id, props.publication.branch)
  return <GitBody {...props} feed={AsyncResult.isSuccess(feed) ? feed.value : undefined} />
}

function FollowedMoreMenu({
  session,
  publication,
  onError,
  onRefresh,
}: {
  readonly session: Session
  readonly publication: BranchPublication
  readonly onError: (error: PanelError | undefined) => void
  readonly onRefresh: () => void
}) {
  const pullRequest = usePullRequest(session.id, publication.branch)
  return (
    <MoreMenu session={session} pullRequest={pullRequest} onError={onError} onRefresh={onRefresh} />
  )
}

function GitBody({
  session,
  error,
  onError: setError,
  stored,
  onStoredChange,
  onReference,
  onInsert,
  openFiles,
  onFileOpenChange,
  onOpenPullRequest,
  heading,
  actions,
  publication,
  feed,
}: GitBodyProps & {
  readonly publication: BranchPublication | undefined
  readonly feed: PullRequestFeed | undefined
}) {
  const diff = useAtomValue(sessionDiffAtom(session.id))
  const commits = useAtomValue(sessionCommitsAtom(session.id))
  const tabsId = useId()
  const [attachTabs, wide] = useIsWide(REVIEW_SPLIT_MIN_WIDTH)

  const files = AsyncResult.isSuccess(diff) ? diff.value.files : []
  const pullRequest = feed?.pullRequest ?? null
  const pullRequestCommands = useMemo((): ReadonlyArray<PaletteCommand> => {
    if (pullRequest === null) return []
    const terms = forgeTerms(pullRequest.forge)
    return [
      {
        id: "pr.open",
        title: `Open the ${terms.noun} in ${terms.site}`,
        group: "Source control",
        detail: `${terms.symbol}${pullRequest.number} ${pullRequest.title}`,
        keywords: ["pr", "mr", "forge", "review"],
        run: () => void window.open(pullRequest.url, "_blank", "noopener,noreferrer"),
      },
      {
        id: "pr.copy",
        title: `Copy the ${terms.noun}'s link`,
        group: "Source control",
        keywords: ["pr", "mr", "url", "clipboard"],
        run: () => void copyToClipboard(pullRequest.url),
      },
    ]
  }, [pullRequest])
  usePaletteCommands("pull-request", pullRequestCommands)
  const views = GIT_VIEWS.filter((each) => each !== "checks" || pullRequest !== null)
  const view = views.includes(stored) ? stored : "overview"
  const setView = (next: GitView) => {
    onStoredChange(next)
    storeGitView(next)
  }

  const counts: Partial<Record<GitView, ReactNode>> = {
    changes: files.length > 0 ? <TabCount>{files.length}</TabCount> : null,
    commits: AsyncResult.isSuccess(commits) ? (
      <TabCount>{`${commits.value.commits.length}${commits.value.more ? "+" : ""}`}</TabCount>
    ) : null,
    checks: feed !== undefined && <ChecksMark checks={feed.checks} />,
  }

  const action =
    publication === undefined ? null : primaryAction({ publication, changed: files.length, feed })
  const note =
    publication === undefined
      ? null
      : footerNote({ action, publication, changed: files.length, feed })

  const footer = publication !== undefined && (action !== null || (note?.text ?? "") !== "") && (
    <div className="shrink-0 pt-1">
      {action?.kind === "commit" ? (
        <CommitBar
          session={session}
          publication={publication}
          files={files}
          note={publication.upstream !== null && publication.ahead > 0 ? (note?.text ?? "") : ""}
        />
      ) : (
        <PaneFooter>
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-xs",
              note?.tone === "destructive" ? "text-destructive" : "text-muted-foreground",
            )}
            title={note?.text}
          >
            {note?.text}
          </span>
          {action !== null && (
            <PrimaryAction
              action={action}
              session={session}
              publication={publication}
              feed={feed}
              onError={setError}
              onOpenPullRequest={onOpenPullRequest}
            />
          )}
        </PaneFooter>
      )}
    </div>
  )
  const split = wide && view === "changes" && files.length > 0
  const panelProps = {
    role: "tabpanel",
    id: `${tabsId}-panel`,
    "aria-labelledby": `${tabsId}-${view}`,
  } as const
  const changes = (
    <DiffTab
      key={session.id}
      session={session}
      onReference={onReference}
      onInsert={onInsert}
      open={openFiles}
      onOpenChange={onFileOpenChange}
      split={split}
    />
  )

  return (
    <>
      <PaneHeader ref={attachTabs} className="@container/git pl-1">
        <div className="hidden max-w-72 min-w-0 shrink-0 items-center px-3 @4xl/git:flex">
          {heading}
        </div>
        <div
          role="tablist"
          aria-label="Source control"
          className="flex min-w-0 flex-1 gap-0.5 overflow-x-auto scroll-fade-e scrollbar-none"
        >
          {views.map((each) => {
            const selected = each === view
            return (
              <button
                key={each}
                type="button"
                role="tab"
                id={`${tabsId}-${each}`}
                aria-selected={selected}
                aria-controls={`${tabsId}-panel`}
                onClick={() => setView(each)}
                className={cn(
                  "flex h-7 shrink-0 items-center gap-1.5 rounded-[10px] px-2 whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  selected
                    ? "bg-selected font-medium text-foreground"
                    : "text-muted-foreground hover:bg-foreground/8 hover:text-foreground",
                )}
              >
                {GIT_VIEW_LABELS[each]}
                {counts[each]}
              </button>
            )
          })}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">{actions}</div>
      </PaneHeader>
      <PaneWell>
        <ChecksBar sessionId={session.id} onInsert={onInsert} />
        {error !== undefined && (
          <div className="relative shrink-0 border-b p-3">
            <ErrorNote title={error.title} message={error.message} />
            <Button
              variant="ghost"
              size="icon-xs"
              className="absolute top-4 right-4"
              onClick={() => setError(undefined)}
              aria-label="Dismiss"
              title="Dismiss"
            >
              <X />
            </Button>
          </div>
        )}
        {split ? (
          <div {...panelProps} className="flex min-h-0 flex-1">
            {changes}
          </div>
        ) : (
          <ScrollArea className="min-h-0 flex-1">
            <div
              {...panelProps}
              className={cn("flex flex-col", (view === "overview" || view === "checks") && "p-4")}
            >
              {view === "overview" && <OverviewTab session={session} onInsert={onInsert} />}
              {view === "changes" && changes}
              {view === "commits" && (
                <CommitsTab session={session} forge={publication?.forge ?? null} />
              )}
              {view === "checks" && publication !== undefined && (
                <ChecksTab session={session} publication={publication} onInsert={onInsert} />
              )}
            </div>
          </ScrollArea>
        )}
      </PaneWell>
      {footer}
    </>
  )
}

function TabCount({ children }: { readonly children: ReactNode }) {
  return <span className="text-xs font-normal text-muted-foreground tabular-nums">{children}</span>
}

function ChecksMark({ checks }: { readonly checks: ReadonlyArray<PullRequestCheck> }) {
  const { overall } = summarizeChecks(checks)
  if (overall === "none") return null
  const status = overall === "failure" ? "failure" : overall === "pending" ? "running" : "success"
  const { Icon, className, label } = CHECK_ICON[status]
  return <Icon className={cn("size-3.5", className)} aria-label={label} />
}

function BranchName({ name }: { readonly name: string | null }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
      <GitBranch className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate" title={name ?? undefined}>
        {name ?? "detached HEAD"}
      </span>
    </span>
  )
}

function PanelHeading({
  session,
  publication,
}: {
  readonly session: Session
  readonly publication: BranchPublication
}) {
  const pullRequest = usePullRequest(session.id, publication.branch)
  return (
    <div className="flex min-w-0 items-center gap-2">
      <BranchName name={publication.branch} />
      {pullRequest !== null && <PullRequestChip pullRequest={pullRequest} />}
    </div>
  )
}

function PullRequestChip({ pullRequest }: { readonly pullRequest: PullRequest }) {
  const { Icon, tone, label } = PULL_REQUEST_STATE[pullRequest.state]
  const terms = forgeTerms(pullRequest.forge)
  return (
    <a
      href={pullRequest.url}
      target="_blank"
      rel="noreferrer"
      className="flex shrink-0 items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium hover:bg-accent"
      title={`${label}: ${pullRequest.title}`}
    >
      <Icon className={cn("size-3.5", tone)} />
      {terms.symbol}
      {pullRequest.number}
    </a>
  )
}
