import { useAtom, useAtomValue } from "@effect/atom-react"
import type { Project, Session } from "@humanity/contracts"
import { Link, useParams } from "@tanstack/react-router"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { Search, Settings, SquarePen } from "lucide-react"
import { type MouseEvent, type ReactNode, useMemo, useState } from "react"
import { BrandMark } from "@/components/brand/BrandMark"
import { Button } from "@/components/ui/button"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { AccountSwitcher } from "@/features/providers/AccountSwitcher"
import { projectsAtom } from "@/features/projects/atoms"
import { allSessionsAtom } from "@/features/session/atoms"
import { ArchiveThreadButton } from "./ArchiveThreadButton.tsx"
import { BulkBar } from "./BulkBar.tsx"
import { InboxButton } from "@/features/review/ApprovalInbox"
import { openSettings } from "@/features/settings/settings"
import { groupNamingAtom, sidebarGroupsAtom, threadFilterAtom } from "./atoms.ts"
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
import { shortcutLabel } from "@/lib/shortcuts"
import {
  DEFAULT_THREAD_FILTER,
  isDefaultFilter,
  matchesQuery,
  type MessageMatches,
  NEEDS_YOU_KEY,
  selectThreads,
  storeFilter,
  type ThreadFilter,
  type ThreadSection,
  WORKING_KEY,
} from "./threadFilter.ts"

const COUNTED: ReadonlySet<string> = new Set([NEEDS_YOU_KEY, WORKING_KEY])

export function AppSidebar({ resizeHandle }: { readonly resizeHandle?: ReactNode }) {
  const { setOpenFloating, isFloating, state } = useSidebar()
  const close = () => setOpenFloating(false)
  const projectsResult = useAtomValue(projectsAtom)
  const projects = AsyncResult.isSuccess(projectsResult) ? projectsResult.value : []
  const [query, setQuery] = useState("")
  const messages = useMessageMatches(query)
  const [filter, setFilterState] = useAtom(threadFilterAtom)
  const setFilter = (next: ThreadFilter) => {
    setFilterState(next)
    storeFilter(next)
  }
  return (
    <Sidebar variant="inset">
      <SidebarHeader className="px-3">
        <div className="titlebar mt-1 mb-4 flex items-center gap-2 pl-2">
          <Link to="/" onClick={close} className="flex min-w-0 flex-1 items-center gap-2">
            <BrandMark className="h-6 w-auto shrink-0" />
            <span className="font-semibold tracking-tight">Humanity</span>
          </Link>
          <SidebarTrigger className="text-muted-foreground" />
        </div>
        <div className="flex items-center gap-0.5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <SidebarInput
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
              className="border-0 bg-transparent pl-8 shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
          </div>
          <InboxButton />
          <ThreadFilterMenu filter={filter} onChange={setFilter} projects={projects} />
          <HeaderLink
            label="New thread"
            shortcut={shortcutLabel("thread.new")}
            onClick={close}
            exact
            to="/"
          >
            <SquarePen />
          </HeaderLink>
        </div>
      </SidebarHeader>
      <SidebarContent viewportClassName="scroll-fade-y">
        <SidebarGroup className="px-3">
          <SidebarGroupContent>
            <Conversations
              onNavigate={close}
              projects={projects}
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
          projects={projects}
          query={query}
          messages={messages}
          filter={filter}
          onNavigate={close}
        />
      </SidebarContent>
      <BulkBar />
      <SidebarFooter className="flex-row items-center gap-1 px-3">
        <AccountSwitcher onNavigate={close} />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="ml-auto"
              aria-label="Settings"
              onClick={() => {
                close()
                openSettings()
              }}
            >
              <Settings />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Settings</TooltipContent>
        </Tooltip>
      </SidebarFooter>
      {!isFloating && state === "expanded" && resizeHandle}
    </Sidebar>
  )
}

function HeaderLink({
  to,
  label,
  shortcut,
  exact = false,
  onClick,
  children,
}: {
  readonly to: "/"
  readonly label: string
  readonly shortcut: string
  readonly exact?: boolean
  readonly onClick: () => void
  readonly children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="muted"
          size="icon"
          className="shrink-0 data-[status=active]:bg-sidebar-accent data-[status=active]:text-sidebar-accent-foreground"
          asChild
        >
          <Link to={to} onClick={onClick} activeOptions={{ exact }} aria-label={label}>
            {children}
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label} ({shortcut})
      </TooltipContent>
    </Tooltip>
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
  const shown = selectThreads(all, query, filter, messages)
  const narrowed = query.trim() !== "" || !isDefaultFilter(filter)
  const groups = AsyncResult.isSuccess(groupsResult) ? groupsResult.value : []
  const layout = sidebarLayout(
    shown,
    filter.groupBy,
    groups.length > 0 || naming?.mode === "new" ? groups : undefined,
    !narrowed,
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
        active={session.id === activeId}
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
          <Section key={section.key} section={section} renderThread={renderThread} />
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
}: {
  readonly section: ThreadSection
  readonly renderThread: (node: ThreadNode) => ReactNode
}) {
  return (
    <section aria-label={section.label} className="flex flex-col pb-3">
      {section.label !== undefined && (
        <h2
          className={cn(
            "flex items-center gap-1.5 px-2 pb-1 text-xs font-medium text-muted-foreground",
            section.key === NEEDS_YOU_KEY && "text-warning",
          )}
        >
          <span className="truncate">{section.label}</span>
          {COUNTED.has(section.key) && (
            <span className="tabular-nums opacity-80">{section.threads.length}</span>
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
