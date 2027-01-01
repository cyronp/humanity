import { useAtom, useAtomValue } from "@effect/atom-react"
import { isNoProject, NO_PROJECT, type Project, type Session } from "@humanity/contracts"
import { Link, useNavigate, useParams } from "@tanstack/react-router"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { ChartColumn, GitMerge, Search, Settings, SquarePen, Waypoints, X } from "lucide-react"
import {
  type MouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { BrandMark } from "@/components/brand/BrandMark"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { TooltipProvider } from "@/components/ui/tooltip"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarInput,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  useSidebar,
} from "@/components/ui/sidebar"
import { projectsAtom } from "@/features/projects/atoms"
import { foldRunsBy } from "@/features/compare/runs"
import { allSessionsAtom } from "@/features/session/atoms"
import { AccountSwitcher } from "@/features/providers/AccountSwitcher"
import { openSettings } from "@/features/settings/settings"
import { useAllTelemetry } from "@/features/telemetry/atoms"
import { appPanel } from "@/features/layout/appPanelState"
import { UpdatesButton } from "@/features/notifications/UpdatesButton"
import { openUsage } from "@/features/usage/usage"
import { useTool } from "@/features/workflow/useWorkflow"
import { BulkBar } from "./BulkBar.tsx"
import { SidebarUpdateButton } from "./SidebarUpdateButton.tsx"
import { InboxButton } from "@/features/review/ApprovalInbox"
import {
  groupNamingAtom,
  sidebarGroupsAtom,
  threadFilterAtom,
  toggleSelected,
  unfoldedTeamsAtom,
} from "./atoms.ts"
import { SidebarGroupTree } from "./SidebarGroups.tsx"
import { DropArea, DropZone } from "./ThreadDrop.tsx"
import { dropErrorAtom, useThreadDrag } from "./threadDrag.ts"
import { layoutOrder, type RowsOf, sidebarLayout } from "./sidebarGroups.ts"
import { ThreadFilterMenu } from "./ThreadFilterMenu.tsx"
import { ThreadHistory } from "./ThreadHistory.tsx"
import { useMessageMatches } from "./messageMatches.ts"
import { TeamToggle } from "./TeamToggle.tsx"
import { ThreadLink } from "./ThreadLink.tsx"
import { ArchivableThread, ThreadList, useMinimalRows } from "./ThreadList.tsx"
import { RenamableThread } from "./ThreadRename.tsx"
import { useThreadMenu } from "./ThreadMenu.tsx"
import { shortcutLabel } from "@/lib/shortcuts"
import {
  ancestorsOf,
  childAttentionMap,
  foldTeams,
  type ThreadNode,
  threadTree,
} from "./threadTree.ts"
import {
  DEFAULT_THREAD_FILTER,
  isDefaultFilter,
  matchesQuery,
  type MessageMatches,
  NEEDS_YOU_KEY,
  REVIEW_KEY,
  selectThreads,
  storeFilter,
  type ThreadFilter,
  type ThreadSection,
  WORKING_KEY,
} from "./threadFilter.ts"
import { Reorder } from "@/components/motion/Reorder"
import { glideIntoView } from "@/lib/motion"

const CARD_DELAY = 500

const COUNTED: ReadonlySet<string> = new Set([NEEDS_YOU_KEY, REVIEW_KEY, WORKING_KEY])

export function AppSidebar({ resizeHandle }: { readonly resizeHandle?: ReactNode }) {
  const briefing = useTool("briefing")
  const mergeTools = useTool("mergeTools")
  const { setOpenFloating, isFloating, state } = useSidebar()
  const navigate = useNavigate()
  const close = useCallback(() => setOpenFloating(false), [setOpenFloating])
  const projectsResult = useAtomValue(projectsAtom)
  const projects = AsyncResult.isSuccess(projectsResult) ? projectsResult.value : []
  const sessions = useAtomValue(allSessionsAtom)
  const threadProjects = useMemo(
    () => (AsyncResult.isSuccess(projectsResult) ? [...projectsResult.value, NO_PROJECT] : []),
    [projectsResult],
  )
  const anyWithoutProject =
    AsyncResult.isSuccess(sessions) &&
    sessions.value.some((session) => isNoProject(session.projectId))
  const [query, setQuery] = useState("")
  const searchInput = useRef<HTMLInputElement>(null)
  const messages = useMessageMatches(query)
  const [filter, setFilterState] = useAtom(threadFilterAtom)
  const setFilter = (next: ThreadFilter) => {
    setFilterState(next)
    storeFilter(next)
  }
  return (
    <Sidebar>
      <div className="titlebar flex h-12 shrink-0 items-center px-4">
        <Link
          to="/"
          onClick={close}
          className="-mx-1 flex min-w-0 items-center gap-2 rounded-md px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BrandMark className="h-5.5 w-auto shrink-0" />
          <span className="truncate text-sm font-semibold tracking-tight">Humanity</span>
        </Link>
      </div>
      <div className="flex shrink-0 items-center gap-0.5 pr-2 pb-1 pl-4">
        <Search className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
        <SidebarInput
          ref={searchInput}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && query !== "") {
              event.preventDefault()
              setQuery("")
            }
          }}
          placeholder="Search"
          aria-label="Search"
          className="min-w-0 flex-1 border-0 bg-transparent px-2 shadow-none focus-visible:ring-0 dark:bg-transparent [&::-webkit-search-cancel-button]:hidden"
        />
        {query !== "" && (
          <IconButton
            variant="muted"
            size="icon-sm"
            label="Clear search"
            className="shrink-0"
            onClick={() => {
              setQuery("")
              searchInput.current?.focus()
            }}
          >
            <X />
          </IconButton>
        )}
        {briefing && <UpdatesButton />}
        <InboxButton />
        <ThreadFilterMenu
          filter={filter}
          onChange={setFilter}
          projects={anyWithoutProject ? threadProjects : projects}
        />
        <IconButton
          variant="muted"
          size="icon-sm"
          side="bottom"
          label="New thread"
          tooltip={`New thread (${shortcutLabel("thread.new")})`}
          className="shrink-0"
          onClick={() => {
            close()
            void navigate({ to: "/" })
          }}
        >
          <SquarePen />
        </IconButton>
      </div>
      <TooltipProvider delayDuration={CARD_DELAY}>
        <SidebarContent viewportClassName="scroll-fade-y">
          <SidebarGroup className="px-2 pt-2 pb-1">
            <SidebarGroupContent>
              <Conversations
                onNavigate={close}
                projects={threadProjects}
                query={query}
                messages={messages}
                filter={filter}
                onReset={() => {
                  setQuery("")
                  setFilter(DEFAULT_THREAD_FILTER)
                }}
              />
            </SidebarGroupContent>
          </SidebarGroup>
          <ThreadHistory
            projects={threadProjects}
            query={query}
            messages={messages}
            filter={filter}
            onNavigate={close}
          />
        </SidebarContent>
      </TooltipProvider>
      <BulkBar />
      <SidebarUpdateButton />
      <div className="flex shrink-0 items-center justify-between p-2">
        <AccountSwitcher onNavigate={close} />
        <div className="flex items-center gap-0.5">
          {mergeTools && (
            <>
              <IconButton
                variant="muted"
                size="icon-sm"
                side="top"
                label="What the agents work on"
                onClick={() => {
                  close()
                  appPanel.show({ kind: "activity" })
                }}
              >
                <Waypoints />
              </IconButton>
              <IconButton
                variant="muted"
                size="icon-sm"
                side="top"
                label="Try a merge"
                onClick={() => {
                  close()
                  appPanel.show({ kind: "merge" })
                }}
              >
                <GitMerge />
              </IconButton>
            </>
          )}
          <IconButton
            variant="muted"
            size="icon-sm"
            side="top"
            label="Usage"
            onClick={() => {
              close()
              openUsage()
            }}
          >
            <ChartColumn />
          </IconButton>
          <IconButton
            variant="muted"
            size="icon-sm"
            side="top"
            label="Settings"
            onClick={() => {
              close()
              openSettings()
            }}
          >
            <Settings />
          </IconButton>
        </div>
      </div>
      {!isFloating && state === "expanded" && resizeHandle}
    </Sidebar>
  )
}

function Conversations({
  onNavigate,
  projects,
  query,
  messages,
  filter,
  onReset,
}: {
  readonly onNavigate: () => void
  readonly projects: ReadonlyArray<Project>
  readonly query: string
  readonly messages: MessageMatches
  readonly filter: ThreadFilter
  readonly onReset: () => void
}) {
  const sessions = useAtomValue(allSessionsAtom)
  const groupsResult = useAtomValue(sidebarGroupsAtom)
  const naming = useAtomValue(groupNamingAtom)
  const dropError = useAtomValue(dropErrorAtom)
  const { sessionId: activeId } = useParams({ strict: false })
  const menu = useThreadMenu()
  const [unfolded, setUnfolded] = useAtom(unfoldedTeamsAtom)
  const telemetry = useAllTelemetry()
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const link = document.querySelector(`[data-thread-link="${activeId ?? ""}"]`)
    if (link !== null) glideIntoView(link, "nearest")
  }, [activeId])

  const byId = useMemo(
    () => new Map(projects.map((project) => [project.id, project] as const)),
    [projects],
  )

  const sessionList = AsyncResult.isSuccess(sessions) ? sessions.value : undefined
  const attentionById = useMemo(
    () => (sessionList === undefined ? undefined : childAttentionMap(sessionList)),
    [sessionList],
  )

  if (!AsyncResult.isSuccess(sessions)) {
    return AsyncResult.isFailure(sessions) ? (
      <p className="px-2 text-xs text-muted-foreground">Could not load threads.</p>
    ) : (
      <SidebarMenu>
        {[0, 1, 2].map((key) => (
          <SidebarMenuItem key={key}>
            <SidebarMenuSkeleton showIcon />
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    )
  }

  const all = sessions.value.flatMap((session) => {
    const project = byId.get(session.projectId)
    return project === undefined ? [] : [{ session, project }]
  })
  const shown = foldRunsBy(selectThreads(all, query, filter, messages), (thread) => thread.session)
  const narrowed = query.trim() !== "" || !isDefaultFilter(filter)
  const groups = AsyncResult.isSuccess(groupsResult) ? groupsResult.value : []
  const layout = sidebarLayout(
    shown,
    filter.groupBy,
    groups.length > 0 || naming?.mode === "new" ? groups : undefined,
    !narrowed,
    telemetry,
  )
  const showsGroups =
    layout.groups !== undefined && (layout.groups.length > 0 || naming !== undefined)
  if (shown.length === 0 && !showsGroups) {
    return narrowed ? (
      <div className="flex flex-col items-start gap-1 px-2 text-xs text-muted-foreground">
        <p>No threads match.</p>
        <Button variant="link" size="xs" className="h-auto p-0" onClick={onReset}>
          Clear search and filters
        </Button>
      </div>
    ) : (
      <p className="px-2 text-xs text-muted-foreground">
        No threads yet. Start one with New thread.
      </p>
    )
  }
  // What a search finds is shown wherever it is.
  const searching = query.trim() !== ""
  const aroundActive = new Set(ancestorsOf(activeId, sessions.value))
  const rowsOf: RowsOf = (nodes) =>
    searching ? nodes : foldTeams(nodes, new Set([...unfolded, ...aroundActive]))
  const renderThread = ({ thread, thread: { session, project }, depth, team }: ThreadNode) => (
    <ThreadItem
      key={session.id}
      session={session}
      depth={depth}
      onContextMenu={(event) => menu.open(event, session)}
      below={
        team !== undefined &&
        !aroundActive.has(session.id) && (
          <TeamToggle
            count={team}
            open={unfolded.has(session.id)}
            onToggle={() => setUnfolded(toggleSelected(unfolded, session.id))}
          />
        )
      }
    >
      <ThreadLink
        session={session}
        project={project}
        activeId={activeId}
        onNavigate={onNavigate}
        attention={attentionById?.get(session.id)}
        hit={matchesQuery(thread, query) ? undefined : messages.get(session.id)}
      />
    </ThreadItem>
  )
  const hasPinned = layout.head.some((section) => section.key === "pinned")
  return (
    <div ref={list} className="relative">
      <Reorder order={layoutOrder(layout)} list={list} still={query !== ""}>
        {!hasPinned && <DropZone target={{ kind: "pinned" }} label="Drop here to pin it" />}
        {layout.head.map((section) =>
          section.key === "pinned" ? (
            <DropArea key={section.key} target={{ kind: "pinned" }}>
              <Section section={section} rowsOf={rowsOf} renderThread={renderThread} />
            </DropArea>
          ) : (
            <Section
              key={section.key}
              section={section}
              rowsOf={rowsOf}
              renderThread={renderThread}
            />
          ),
        )}
        {showsGroups && layout.groups !== undefined && (
          <SidebarGroupTree nodes={layout.groups} rowsOf={rowsOf} renderThread={renderThread} />
        )}
        {showsGroups && layout.tail.length === 0 && (
          <DropZone target={{ kind: "ungrouped" }} label="Drop here to ungroup" />
        )}
        {layout.tail.map((section) =>
          showsGroups ? (
            <DropArea key={section.key} target={{ kind: "ungrouped" }}>
              <Section section={section} rowsOf={rowsOf} renderThread={renderThread} />
            </DropArea>
          ) : (
            <Section
              key={section.key}
              section={section}
              rowsOf={rowsOf}
              renderThread={renderThread}
            />
          ),
        )}
        {dropError !== undefined && (
          <p role="alert" className="px-2 pt-1 text-xs text-destructive">
            {dropError}
          </p>
        )}
      </Reorder>
      {menu.element}
    </div>
  )
}

function Section({
  section,
  rowsOf,
  renderThread,
}: {
  readonly section: ThreadSection
  readonly rowsOf: RowsOf
  readonly renderThread: (node: ThreadNode) => ReactNode
}) {
  const minimal = useMinimalRows()
  const tree = threadTree(section.threads)
  return (
    <section aria-label={section.label} className={cn("flex flex-col", minimal ? "pb-3" : "pb-5")}>
      {section.label !== undefined && (
        <h2
          data-motion-key={`section:${section.key}`}
          className={cn(
            "flex items-center gap-1.5 px-2 pb-1 text-xs font-medium text-muted-foreground",
            section.key === NEEDS_YOU_KEY && "text-warning",
          )}
        >
          <span className="truncate">{section.label}</span>
          {COUNTED.has(section.key) && (
            <span className="tabular-nums">{tree.filter(({ depth }) => depth === 0).length}</span>
          )}
        </h2>
      )}
      <ThreadList>{rowsOf(tree).map(renderThread)}</ThreadList>
    </section>
  )
}

export function ThreadItem({
  session,
  depth = 0,
  onContextMenu,
  below,
  children,
}: {
  readonly session: Session
  readonly depth?: number
  readonly onContextMenu: (event: MouseEvent) => void
  readonly below?: ReactNode
  readonly children: ReactNode
}) {
  const drag = useThreadDrag(session)
  const minimal = useMinimalRows()
  return (
    <SidebarMenuItem
      {...drag}
      data-motion-key={session.id}
      style={depth === 0 ? undefined : { marginLeft: `${depth * 0.75}rem` }}
      className={cn(
        "data-dragging:opacity-40",
        depth > 0 && "border-l border-sidebar-border pl-1",
        depth > 0 &&
          !minimal &&
          "before:absolute before:bottom-full before:-left-px before:h-3 before:w-px before:bg-sidebar-border",
      )}
      onContextMenu={onContextMenu}
    >
      <RenamableThread session={session}>
        <ArchivableThread session={session}>{children}</ArchivableThread>
      </RenamableThread>
      {below}
    </SidebarMenuItem>
  )
}
