import { Hint } from "@/components/Hint"
import { useThreadTelemetry } from "@/features/telemetry/atoms"
import { RailButton, RailCount } from "@/components/RailButton"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  type AgentComment,
  type BranchPublication,
  type PullRequest,
  type PullRequestCheck,
  type PullRequestFeed,
  type Session,
  forgeTerms,
  plural,
  isNoProject,
} from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import {
  Bug,
  FolderTree,
  GitBranch,
  GitPullRequestArrow,
  Globe,
  History,
  Images,
  StickyNote,
  X,
} from "lucide-react"
import {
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
import { preloadWhenIdle } from "@/lib/preload"
import { useStoredWidth } from "@/lib/resize"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { ErrorNote } from "@/components/ErrorNote"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { usePageErrorCount } from "@/features/browser/pageErrors"
import type { CaptureTarget } from "@/features/browser/BrowserView"
import type { BrowserState } from "@/features/browser/useBrowser"
import type { InsertBlock } from "@/features/chat/blocks"
import { useWidePanel } from "@/features/layout/panelWidth"
import { copyToClipboard } from "@/lib/clipboard"
import { shortcutLabel } from "@/lib/shortcuts"
import {
  publicationAtom,
  refreshPullRequestAtom,
  scopeDiffAtom,
  sessionCommitsAtom,
  sessionDiffAtom,
} from "../atoms.ts"
import { ChecksBar } from "../ChecksBar.tsx"
import { ChecksButton } from "../ChecksButton.tsx"
import { SyncButton } from "../SyncButton.tsx"
import { CHECK_ICON } from "./PullRequestChecks.tsx"
import { useIsWide } from "@/lib/useIsWide"
import { MoreMenu } from "./MoreMenu.tsx"
import { PaneFooter, PaneHeader, PaneWell } from "./Pane.tsx"
import { CommitBar, type PanelError, PrimaryAction } from "./PrimaryAction.tsx"
import { checkoutMoved, footerNote, primaryAction, summarizeChecks } from "./publication.ts"
import { PULL_REQUEST_STATE } from "./PullRequestHeading.tsx"
import {
  GIT_VIEW_LABELS,
  GIT_VIEWS,
  type GitView,
  gitViews,
  SHELF_LABELS,
  SHELF_SHORTCUTS,
  toolsOf,
  type GuestTool,
  isGuest,
  shelfTools,
  type ShelfBadge,
  type ShelfState,
  type ShelfTool,
  shelfBadges,
} from "./shelf.ts"
import { usePullRequest, usePullRequestFeed } from "./usePullRequestFeed.ts"
import { dismissGuest, useOpenGuests } from "./guests.ts"
import { onGitViewRequest } from "./gitViewRequest.ts"
import { chooseScope, scopeKey, type TurnsByMessage, useDiffScope } from "./diffScope.ts"
import { Swap } from "@/components/motion/Swap"
import { slideSelection } from "@/lib/slideSelection"
import { useActiveInView } from "@/lib/useActiveInView"

const loadFilesPanel = () => import("@/features/files/FilesPanel")

const FilesPanel = lazy(loadFilesPanel)
const NotesPanel = lazy(() => import("@/features/notes/NotesPanel"))
const ReplayPanel = lazy(() => import("@/features/replay/ReplayPanel"))
const VisualPanel = lazy(() => import("@/features/visual/VisualPanel"))
const BugReportPanel = lazy(() => import("@/features/bug-report/BugReportPanel"))
const BrowserView = lazy(() =>
  import("@/features/browser/BrowserView").then((module) => ({ default: module.BrowserView })),
)
const DiffTab = lazy(() => import("./DiffTab.tsx").then((module) => ({ default: module.DiffTab })))
const CommitsTab = lazy(() =>
  import("./CommitsTab.tsx").then((module) => ({ default: module.CommitsTab })),
)
const PullRequestTab = lazy(() =>
  import("./PullRequestTab.tsx").then((module) => ({ default: module.PullRequestTab })),
)
const OpenPullRequestPage = lazy(() =>
  import("./OpenPullRequestPage.tsx").then((module) => ({ default: module.OpenPullRequestPage })),
)

const ICONS: Readonly<Record<ShelfTool, ReactNode>> = {
  files: <FolderTree />,
  git: <GitPullRequestArrow />,
  browser: <Globe />,
  notes: <StickyNote />,
  replay: <History />,
  visual: <Images />,
  bug: <Bug />,
}

interface ToolRailProps {
  readonly session: Session
  readonly shelf: ShelfState
  readonly guests: ReadonlyArray<GuestTool>
  readonly browserUnseen: boolean
  readonly onSelect: (tool: ShelfTool) => void
  readonly onSplit?: ((tool: ShelfTool) => void) | undefined
}

export function ToolRail(props: ToolRailProps) {
  return isNoProject(props.session.projectId) ? (
    <ToolButtons {...props} counted={NO_BADGES} />
  ) : (
    <RepositoryToolRail {...props} />
  )
}

const NO_BADGES: Partial<Record<ShelfTool, ShelfBadge>> = {}

function RepositoryToolRail(props: ToolRailProps) {
  const { session } = props
  const telemetry = useThreadTelemetry(session.id)
  const publication = useAtomValue(publicationAtom(session.id))
  const refreshPublication = useAtomRefresh(publicationAtom(session.id))

  useEffect(() => {
    refreshPublication()
    window.addEventListener("focus", refreshPublication)
    return () => window.removeEventListener("focus", refreshPublication)
  }, [session.status, session.branch, session.worktreePath, refreshPublication])

  // During a turn telemetry follows tool writes. At rest publication also tracks editor saves and Git actions.
  const branch = AsyncResult.isSuccess(publication) ? publication.value : undefined
  const changed =
    session.status === "running" || branch === undefined || checkoutMoved(branch)
      ? telemetry?.diff?.files
      : branch.uncommitted
  return <ToolButtons {...props} counted={shelfBadges(changed, branch)} />
}

function ToolButtons({
  session,
  shelf,
  guests,
  browserUnseen,
  onSelect,
  onSplit,
  counted,
}: ToolRailProps & { readonly counted: Partial<Record<ShelfTool, ShelfBadge>> }) {
  useEffect(() => preloadWhenIdle(loadFilesPanel), [])
  const pageErrors = usePageErrorCount(session.id)
  const opened = useOpenGuests(session.id)
  const here = guests.filter(
    (tool) => opened.includes(tool) || (shelf.open && shelfTools(shelf).includes(tool)),
  )
  const badges: Partial<Record<ShelfTool, ShelfBadge>> = {
    ...counted,
    ...(pageErrors === 0
      ? {}
      : { browser: { count: pageErrors, label: plural(pageErrors, "console error") } }),
  }

  return (
    <>
      {[...toolsOf(session.projectId), ...here].map((tool) => {
        const active = shelf.open && (shelf.tool === tool || shelf.split === tool)
        const badge = badges[tool]
        const dot = tool === "browser" && browserUnseen
        const shortcut = SHELF_SHORTCUTS[tool]
        const notes = [
          dot ? "A new address" : badge?.label,
          onSplit === undefined || active ? undefined : "Alt+click to open beside",
        ].filter((note) => note !== undefined)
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
              <span className="flex flex-col">
                {shortcut === undefined
                  ? SHELF_LABELS[tool]
                  : `${SHELF_LABELS[tool]} (${shortcutLabel(shortcut)})`}
                {notes.length > 0 && <span className="opacity-70">{notes.join(". ")}</span>}
              </span>
            }
          >
            {ICONS[tool]}
            {badge !== undefined && <RailCount count={badge.count} />}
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

const RETAINED_BROWSER =
  "pointer-events-none fixed top-0 left-[-200vw] flex h-dvh w-[min(55vw,60rem)] flex-col"

export function ToolPanel({
  session,
  activity,
  turns,
  agentComments,
  tool,
  split,
  visible,
  browser,
  onReference,
  onCapture,
  onClose,
  onLeave,
}: {
  readonly session: Session
  readonly activity: number
  readonly turns: TurnsByMessage
  readonly agentComments: ReadonlyArray<AgentComment>
  readonly onClose: (tool: ShelfTool) => void
  readonly onLeave: (() => void) | undefined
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
  const opened = useOpenGuests(session.id)
  const held = opened.filter((guest) => !panes.includes(guest))
  useWidePanel(visible && (panes.length > 1 || panes.includes("visual")))
  const [openFiles, setOpenFiles] = useState<ReadonlySet<string>>(new Set())
  const setFileOpen = (key: string, open: boolean) =>
    setOpenFiles((current) => {
      const next = new Set(current)
      if (open) next.add(key)
      else next.delete(key)
      return next
    })
  const sized = panes.length > 1 && splitWidth !== null
  const paneStyle = (index: number) =>
    ({
      order: index === 0 ? 0 : 2,
      ...(index === 0 && sized ? { "--split": `${splitWidth}px` } : {}),
    }) as CSSProperties
  const paneClass = (index: number) =>
    cn(
      "relative flex min-h-0 min-w-0 flex-1 flex-col",
      index === 0 && sized && "@[35.25rem]/tools:flex-[0_0_var(--split)]",
      index === 0 && panes.length > 1 && "@[35.25rem]/tools:[--pane-end:0px]",
      index === 1 &&
        "border-t border-(--frame) [--pane-start:0px] @[35.25rem]/tools:border-t-0 @[35.25rem]/tools:border-l @max-[35.25rem]/tools:[--pane-drag:initial] @max-[35.25rem]/tools:[--pane-end:0px] @max-[35.25rem]/tools:[--pane-height:initial]",
    )
  const guest = (pane: GuestTool, shown: boolean) => {
    const props = {
      session,
      visible: shown,
      onLeave,
      onClose: () => {
        onClose(pane)
        dismissGuest(session.id, pane)
      },
    }
    return (
      <Suspense fallback={null}>
        {pane === "notes" ? (
          <NotesPanel session={session} />
        ) : pane === "replay" ? (
          <ReplayPanel {...props} activity={activity} />
        ) : pane === "visual" ? (
          <VisualPanel {...props} />
        ) : (
          <BugReportPanel {...props} />
        )}
      </Suspense>
    )
  }
  const content = (pane: ShelfTool) => (
    <>
      {pane === "files" && (
        <Suspense fallback={null}>
          <FilesPanel session={session} activity={activity} onReference={onReference} />
        </Suspense>
      )}
      {pane === "git" && (
        <GitPanel
          session={session}
          activity={activity}
          turns={turns}
          agentComments={agentComments}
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
        className="-right-1 hidden @[35.25rem]/tools:block"
      />
    ) : null
  return (
    <div className="@container/tools flex min-h-0 flex-1">
      <div ref={row} className="flex min-h-0 min-w-0 flex-1 flex-col @[35.25rem]/tools:flex-row">
        {visible &&
          panes.map((pane, index) =>
            pane === "browser" || isGuest(pane) ? null : (
              <div
                key={pane}
                ref={index === 0 ? firstPane : undefined}
                className={paneClass(index)}
                style={paneStyle(index)}
                data-shelf-pane={pane}
              >
                {content(pane)}
                {index === 0 && divider}
              </div>
            ),
          )}
        {/* Kept while out of sight, so a half written report is still there. */}
        {[...panes.filter(isGuest), ...held].map((pane) => {
          const index = panes.indexOf(pane)
          const shown = visible && index !== -1
          return (
            <div
              key={pane}
              ref={shown && index === 0 ? firstPane : undefined}
              className={shown ? paneClass(index) : "hidden"}
              style={shown ? paneStyle(index) : undefined}
              data-shelf-pane={pane}
            >
              {guest(pane, shown)}
              {shown && index === 0 && divider}
            </div>
          )
        })}
        {browserKept && (
          <div
            ref={browserShown && browserPane === 0 ? firstPane : undefined}
            className={browserShown ? paneClass(browserPane) : RETAINED_BROWSER}
            style={browserShown ? paneStyle(browserPane) : undefined}
            inert={!browserShown}
            aria-hidden={browserShown ? undefined : true}
            data-shelf-pane="browser"
          >
            <Suspense fallback={null}>
              <BrowserView browser={browser} visible={browserShown} onCapture={onCapture} />
            </Suspense>
            {browserShown && browserPane === 0 && divider}
          </div>
        )}
      </div>
    </div>
  )
}

const SPLIT_MIN_WIDTH = 280
const REVIEW_SPLIT_MIN_WIDTH = 880

function GitPanel({
  session,
  activity,
  turns,
  agentComments,
  onReference,
  onInsert,
  openFiles,
  onFileOpenChange,
}: {
  readonly session: Session
  readonly activity: number
  readonly turns: TurnsByMessage
  readonly agentComments: ReadonlyArray<AgentComment>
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
    window.addEventListener("focus", refreshDiff)
    return () => window.removeEventListener("focus", refreshDiff)
  }, [
    activity,
    session.branch,
    session.worktreePath,
    refreshDiff,
    refreshCommits,
    refreshPublication,
  ])

  const refresh = () => {
    refreshDiff()
    refreshCommits()
    refreshPublication()
    refreshPullRequest({ payload: { sessionId: session.id } })
  }

  const branch = AsyncResult.isSuccess(publication) ? publication.value : undefined
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<PanelError>()
  const [view, setView] = useState<GitView>(() => gitViews.read(session.id))
  useEffect(
    () =>
      onGitViewRequest(session.id, (next) => {
        if (next === "changes") chooseScope(session.id, undefined)
        setView(next)
      }),
    [session.id],
  )
  const body = {
    session,
    activity,
    turns,
    agentComments,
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
      <Suspense fallback={null}>
        <OpenPullRequestPage
          session={session}
          publication={branch}
          forge={branch.forge}
          branch={branch.branch}
          onBack={() => setOpening(false)}
          onOpened={() => {
            setOpening(false)
            setView("pull-request")
          }}
        />
      </Suspense>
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
  readonly activity: number
  readonly turns: TurnsByMessage
  readonly agentComments: ReadonlyArray<AgentComment>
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
  activity,
  turns,
  agentComments,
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
  const [attachWell, wide] = useIsWide(REVIEW_SPLIT_MIN_WIDTH)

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
  const view = stored
  const setView = (next: GitView) => {
    onStoredChange(next)
    gitViews.write(session.id, next)
  }
  const scope = useDiffScope({
    sessionId: session.id,
    turns,
    activity,
    enabled: view === "changes" && (publication === undefined || !checkoutMoved(publication)),
  })
  const scoped = useAtomValue(scopeDiffAtom(session.id, scope ?? "uncommitted"))
  const shown = AsyncResult.isSuccess(scoped) ? scoped.value.files.length : 0
  const changed = view === "changes" && scope !== undefined ? shown : files.length

  const counts: Partial<Record<GitView, ReactNode>> = {
    changes:
      changed > 0 ? <TabCount className="@max-[18rem]/git:hidden">{changed}</TabCount> : null,
    commits: AsyncResult.isSuccess(commits) ? (
      <TabCount
        className={ROOMY_ONLY}
      >{`${commits.value.commits.length}${commits.value.more ? "+" : ""}`}</TabCount>
    ) : null,
    "pull-request": pullRequest !== null && feed !== undefined && (
      <>
        <TabCount
          className={ROOMY_ONLY}
        >{`${forgeTerms(pullRequest.forge).symbol}${pullRequest.number}`}</TabCount>
        <ChecksMark checks={feed.checks} />
      </>
    ),
  }

  const action =
    publication === undefined ? null : primaryAction({ publication, changed: files.length, feed })
  const note =
    publication === undefined
      ? null
      : footerNote({ action, publication, changed: files.length, feed })

  const footer = (
    <div className="shrink-0">
      {publication !== undefined && action?.kind === "commit" ? (
        <CommitBar
          session={session}
          publication={publication}
          files={files}
          checks={
            <ChecksBar
              sessionId={session.id}
              onInsert={onInsert}
              className="border-b border-border/60"
            />
          }
          onCommitted={() => onStoredChange(pullRequest === null ? "commits" : "pull-request")}
          onPushFailed={setError}
        />
      ) : (
        <>
          <ChecksBar
            sessionId={session.id}
            onInsert={onInsert}
            className="border-t border-(--frame)"
          />
          {publication !== undefined && (action !== null || (note?.text ?? "") !== "") && (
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
        </>
      )}
    </div>
  )
  const tabStrip = useRef<HTMLDivElement>(null)
  useEffect(() => slideSelection(tabStrip.current), [])
  useActiveInView(tabStrip, view, GIT_VIEWS.length)
  const split = wide && view === "changes" && scope !== undefined && shown > 0
  const panelProps = {
    role: "tabpanel",
    id: `${tabsId}-panel`,
    "aria-labelledby": `${tabsId}-${view}`,
  } as const
  const changes = scope !== undefined && (
    <Suspense fallback={null}>
      <DiffTab
        key={`${session.id} ${scopeKey(scope)}`}
        session={session}
        scope={scope}
        turns={turns}
        agentComments={agentComments}
        activity={activity}
        onReference={onReference}
        onInsert={onInsert}
        open={openFiles}
        onOpenChange={onFileOpenChange}
        split={split}
        footer={split ? footer : undefined}
      />
    </Suspense>
  )

  return (
    <>
      <PaneHeader className="@container/git pl-1">
        <div className="hidden max-w-72 min-w-0 shrink-0 items-center px-3 @4xl/git:flex">
          {heading}
        </div>
        <div
          ref={tabStrip}
          role="tablist"
          aria-label="Source control"
          className="isolate flex min-w-0 flex-1 gap-0.5 overflow-x-auto scroll-fade-e scrollbar-none"
        >
          {GIT_VIEWS.map((each) => {
            const selected = each === view
            const forged = each === "pull-request"
            const label =
              forged && publication?.forge === "gitlab" ? "Merge request" : GIT_VIEW_LABELS[each]
            return (
              <Hint key={each} label={forged ? label : undefined}>
                <button
                  type="button"
                  role="tab"
                  id={`${tabsId}-${each}`}
                  aria-selected={selected}
                  aria-controls={`${tabsId}-panel`}
                  onClick={() => setView(each)}
                  className={cn(
                    "flex h-7 shrink-0 items-center gap-1.5 rounded-[10px] px-2.5 @max-[18rem]/git:px-2 whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    selected
                      ? "slide-pill font-medium text-foreground"
                      : "text-muted-foreground hover:bg-foreground/8 hover:text-foreground",
                  )}
                >
                  {forged ? (
                    <>
                      <span className="sr-only @[25rem]/git:not-sr-only">{label}</span>
                      <span aria-hidden="true" className="@[25rem]/git:hidden">
                        {label === "Merge request" ? "MR" : "PR"}
                      </span>
                    </>
                  ) : (
                    label
                  )}
                  {counts[each]}
                </button>
              </Hint>
            )
          })}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">{actions}</div>
      </PaneHeader>
      <PaneWell ref={attachWell}>
        {error !== undefined && (
          <div className="relative shrink-0 border-b p-3">
            <ErrorNote title={error.title} message={error.message} />
            <Hint label="Dismiss">
              <Button
                variant="ghost"
                size="icon-xs"
                className="absolute top-4 right-4"
                onClick={() => setError(undefined)}
                aria-label="Dismiss"
              >
                <X />
              </Button>
            </Hint>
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
              key={view}
              className={cn(
                "flex animate-in flex-col duration-100 ease-out fade-in-0",
                view === "pull-request" && "p-3.5",
              )}
            >
              {view === "changes" && changes}
              {view === "commits" && (
                <Suspense fallback={null}>
                  <CommitsTab session={session} forge={publication?.forge ?? null} />
                </Suspense>
              )}
              {view === "pull-request" && (
                <Suspense fallback={null}>
                  <PullRequestTab session={session} onInsert={onInsert} />
                </Suspense>
              )}
            </div>
          </ScrollArea>
        )}
      </PaneWell>
      {!split && footer}
    </>
  )
}

const ROOMY_ONLY = "hidden @[25rem]/git:inline"

function TabCount({
  className,
  children,
}: {
  readonly className?: string
  readonly children: ReactNode
}) {
  return (
    <span className={cn("text-xs font-normal text-muted-foreground tabular-nums", className)}>
      {children}
    </span>
  )
}

function ChecksMark({ checks }: { readonly checks: ReadonlyArray<PullRequestCheck> }) {
  const { overall } = summarizeChecks(checks)
  if (overall === "none") return null
  const status = overall === "failure" ? "failure" : overall === "pending" ? "running" : "success"
  const { Icon, className, label } = CHECK_ICON[status]
  return (
    <Swap id={status}>
      <Icon className={cn("size-3.5", className)} aria-label={label} />
    </Swap>
  )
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
    <Hint label={`${label}: ${pullRequest.title}`}>
      <a
        href={pullRequest.url}
        target="_blank"
        rel="noreferrer"
        className="flex shrink-0 items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium hover:bg-accent"
      >
        <Icon className={cn("size-3.5", tone)} />
        {terms.symbol}
        {pullRequest.number}
      </a>
    </Hint>
  )
}
