import { useAtom, useAtomValue } from "@effect/atom-react"
import { isNoProject, NO_PROJECT, type Project, type Session } from "@humanity/contracts"
import { useParams } from "@tanstack/react-router"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { Search, X } from "lucide-react"
import { type MouseEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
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
import { useAllTelemetry } from "@/features/telemetry/atoms"
import { ArchiveThreadButton } from "./ArchiveThreadButton.tsx"
import { BulkBar } from "./BulkBar.tsx"
import { InboxButton } from "@/features/review/ApprovalInbox"
import { groupNamingAtom, sidebarGroupsAtom, sidebarPlaceAtom, threadFilterAtom } from "./atoms.ts"
import {
  knownPlace,
  placeFilter,
  samePlace,
  type SidebarPlace,
  storePlace,
  threadsInPlace,
} from "./sidebarPlace.ts"
import { SidebarRail } from "./SidebarRail.tsx"
import { SidebarGroupTree } from "./SidebarGroups.tsx"
import { DropArea, DropZone } from "./ThreadDrop.tsx"
import { dropErrorAtom, useThreadDrag } from "./threadDrag.ts"
import { sidebarLayout } from "./sidebarGroups.ts"
import { ThreadFilterMenu } from "./ThreadFilterMenu.tsx"
import { ThreadHistory } from "./ThreadHistory.tsx"
import { useMessageMatches } from "./messageMatches.ts"
import { ThreadLink } from "./ThreadLink.tsx"
import { RenamableThread } from "./ThreadRename.tsx"
import { useThreadMenu } from "./ThreadMenu.tsx"
import { childAttention, type ThreadNode, threadTree } from "./threadTree.ts"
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

const EMPTY_PLACE: Readonly<Record<SidebarPlace["kind"], string>> = {
  all: "No threads yet. Start one with New thread.",
  "needs-you": "Nothing needs you right now.",
  project: "No threads in this project yet.",
}

const COUNTED: ReadonlySet<string> = new Set([NEEDS_YOU_KEY, REVIEW_KEY, WORKING_KEY])

export function AppSidebar({ resizeHandle }: { readonly resizeHandle?: ReactNode }) {
  const { open, setOpen, setOpenFloating, isFloating, state } = useSidebar()
  const close = () => setOpenFloating(false)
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
  const [storedPlace, setPlace] = useAtom(sidebarPlaceAtom)
  const place = knownPlace(storedPlace, projects)
  const placed = placeFilter(filter, place)
  const listed = isFloating || open
  const goTo = (next: SidebarPlace) => {
    if (!isFloating && open && samePlace(place, next)) {
      setOpen(false)
      return
    }
    setPlace(next)
    storePlace(next)
    setQuery("")
    if (!isFloating) setOpen(true)
  }
  const title =
    place.kind === "project"
      ? projects.find((project) => project.id === place.projectId)?.name
      : place.kind === "needs-you"
        ? "Needs you"
        : "All threads"
  return (
    <Sidebar collapsible="icon">
      <div className="flex min-h-0 flex-1">
        <SidebarRail
          place={place}
          open={listed}
          projects={projects}
          sessions={AsyncResult.isSuccess(sessions) ? sessions.value : []}
          onPlace={goTo}
          onNavigate={close}
        />
        <div
          className={cn(
            "well flex min-w-0 flex-1 flex-col overflow-hidden border-0 border-l",
            !listed && "hidden",
          )}
        >
          <div className="titlebar flex h-12 shrink-0 items-center gap-1 pr-2 pl-3">
            <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{title}</h2>
            {place.kind === "needs-you" && <InboxButton />}
          </div>
          <div className="flex shrink-0 items-center gap-1 pr-2 pb-1 pl-3">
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
              className="min-w-0 flex-1 border-0 bg-transparent px-1 shadow-none focus-visible:ring-0 dark:bg-transparent [&::-webkit-search-cancel-button]:hidden"
            />
            {query !== "" && (
              <IconButton
                variant="muted"
                size="icon-sm"
                label="Clear search"
                className="shrink-0 hover:bg-sidebar-accent"
                onClick={() => {
                  setQuery("")
                  searchInput.current?.focus()
                }}
              >
                <X />
              </IconButton>
            )}
            {place.kind !== "needs-you" && (
              <ThreadFilterMenu
                filter={filter}
                onChange={setFilter}
                projects={anyWithoutProject ? threadProjects : projects}
                oneProject={place.kind === "project"}
              />
            )}
          </div>
          <SidebarContent viewportClassName="scroll-fade-y">
            <SidebarGroup className="px-1 py-1">
              <SidebarGroupContent>
                <Conversations
                  onNavigate={close}
                  projects={threadProjects}
                  query={query}
                  messages={messages}
                  place={place}
                  filter={placed}
                  filtered={place.kind !== "needs-you" && !isDefaultFilter(filter)}
                  onReset={() => {
                    setQuery("")
                    setFilter(DEFAULT_THREAD_FILTER)
                  }}
                />
              </SidebarGroupContent>
            </SidebarGroup>
            {place.kind !== "needs-you" && (
              <ThreadHistory
                projects={threadProjects}
                query={query}
                messages={messages}
                filter={placed}
                onNavigate={close}
              />
            )}
          </SidebarContent>
          <BulkBar />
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
  place,
  filter,
  filtered,
  onReset,
}: {
  readonly onNavigate: () => void
  readonly projects: ReadonlyArray<Project>
  readonly query: string
  readonly messages: MessageMatches
  readonly place: SidebarPlace
  readonly filter: ThreadFilter
  readonly filtered: boolean
  readonly onReset: () => void
}) {
  const sessions = useAtomValue(allSessionsAtom)
  const groupsResult = useAtomValue(sidebarGroupsAtom)
  const naming = useAtomValue(groupNamingAtom)
  const dropError = useAtomValue(dropErrorAtom)
  const { sessionId: activeId } = useParams({ strict: false })
  const menu = useThreadMenu()
  const telemetry = useAllTelemetry()
  useEffect(() => {
    document
      .querySelector(`[data-thread-link="${activeId ?? ""}"]`)
      ?.scrollIntoView({ block: "nearest" })
  }, [activeId])

  const byId = useMemo(
    () => new Map(projects.map((project) => [project.id, project] as const)),
    [projects],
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
  const shown = foldRunsBy(
    selectThreads(threadsInPlace(all, place, telemetry), query, filter, messages),
    (thread) => thread.session,
  )
  const narrowed = query.trim() !== "" || filtered
  const groups = AsyncResult.isSuccess(groupsResult) ? groupsResult.value : []
  const layout = sidebarLayout(
    shown,
    filter.groupBy,
    place.kind !== "needs-you" && (groups.length > 0 || naming?.mode === "new")
      ? groups
      : undefined,
    !narrowed && place.kind === "all",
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
      <p className="px-2 text-xs text-muted-foreground">{EMPTY_PLACE[place.kind]}</p>
    )
  }
  const renderThread = ({ thread, thread: { session, project }, depth }: ThreadNode) => (
    <ThreadItem
      key={session.id}
      session={session}
      depth={depth}
      onContextMenu={(event) => menu.open(event, session)}
    >
      <ThreadLink
        session={session}
        project={project}
        activeId={activeId}
        onNavigate={onNavigate}
        attention={childAttention(session.id, sessions.value)}
        hit={matchesQuery(thread, query) ? undefined : messages.get(session.id)}
      />
    </ThreadItem>
  )
  const hasPinned = layout.head.some((section) => section.key === "pinned")
  return (
    <>
      {!hasPinned && <DropZone target={{ kind: "pinned" }} label="Drop here to pin it" />}
      {layout.head.map((section) =>
        section.key === "pinned" ? (
          <DropArea key={section.key} target={{ kind: "pinned" }}>
            <Section section={section} renderThread={renderThread} />
          </DropArea>
        ) : (
          <Section
            key={section.key}
            section={section}
            renderThread={renderThread}
            titled={place.kind !== "needs-you"}
          />
        ),
      )}
      {showsGroups && layout.groups !== undefined && (
        <SidebarGroupTree nodes={layout.groups} renderThread={renderThread} />
      )}
      {showsGroups && layout.tail.length === 0 && (
        <DropZone target={{ kind: "ungrouped" }} label="Drop here to take it out of its group" />
      )}
      {layout.tail.map((section) =>
        showsGroups ? (
          <DropArea key={section.key} target={{ kind: "ungrouped" }}>
            <Section section={section} renderThread={renderThread} />
          </DropArea>
        ) : (
          <Section key={section.key} section={section} renderThread={renderThread} />
        ),
      )}
      {dropError !== undefined && (
        <p role="alert" className="px-2 pt-1 text-xs text-destructive">
          {dropError}
        </p>
      )}
      {menu.element}
    </>
  )
}

function Section({
  section,
  renderThread,
  titled = true,
}: {
  readonly section: ThreadSection
  readonly renderThread: (node: ThreadNode) => ReactNode
  readonly titled?: boolean
}) {
  return (
    <section aria-label={section.label} className="flex flex-col pb-3">
      {titled && section.label !== undefined && (
        <h2
          className={cn(
            "flex items-center gap-1.5 px-2 pb-1 text-xs font-medium text-muted-foreground",
            section.key === NEEDS_YOU_KEY && "text-warning",
          )}
        >
          <span className="truncate">{section.label}</span>
          {COUNTED.has(section.key) && (
            <span className="tabular-nums">{section.threads.length}</span>
          )}
        </h2>
      )}
      <SidebarMenu className="gap-0.5">{threadTree(section.threads).map(renderThread)}</SidebarMenu>
    </section>
  )
}

export function ThreadItem({
  session,
  depth = 0,
  onContextMenu,
  children,
}: {
  readonly session: Session
  readonly depth?: number
  readonly onContextMenu: (event: MouseEvent) => void
  readonly children: ReactNode
}) {
  const drag = useThreadDrag(session)
  return (
    <SidebarMenuItem
      {...drag}
      style={depth === 0 ? undefined : { marginLeft: `${depth * 0.75}rem` }}
      className={cn("data-dragging:opacity-40", depth > 0 && "border-l border-sidebar-border pl-1")}
      onContextMenu={onContextMenu}
    >
      <RenamableThread session={session}>
        {children}
        <ArchiveThreadButton
          session={session}
          className="absolute top-1 right-1.5 bg-sidebar-accent opacity-0 transition-opacity group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 pointer-coarse:opacity-100"
        />
      </RenamableThread>
    </SidebarMenuItem>
  )
}
