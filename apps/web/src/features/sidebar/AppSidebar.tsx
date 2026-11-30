import { useAtom, useAtomValue } from "@effect/atom-react"
import type { Project } from "@humanity/contracts"
import { Link, useParams } from "@tanstack/react-router"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { ChartColumn, Inbox, Search, Settings, SquarePen } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
import { BrandMark } from "@/components/BrandMark"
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
import { EndSessionButton } from "@/features/session/EndSessionButton"
import { openSettings } from "@/features/settings/settings"
import { openUsage } from "@/features/usage/usage"
import { openInbox, usePendingApprovals } from "@/features/inbox/inbox"
import { threadFilterAtom } from "./atoms.ts"
import { ThreadFilterMenu } from "./ThreadFilterMenu.tsx"
import { ThreadHistory } from "./ThreadHistory.tsx"
import { useMessageMatches } from "./messageMatches.ts"
import { ThreadLink } from "./ThreadLink.tsx"
import { childAttention, threadTree } from "./threadTree.ts"
import {
  DEFAULT_THREAD_FILTER,
  isDefaultFilter,
  matchesQuery,
  type MessageMatches,
  selectThreads,
  storeFilter,
  type ThreadFilter,
} from "./threadFilter.ts"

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
    <Sidebar>
      <SidebarHeader>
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
          <ThreadFilterMenu filter={filter} onChange={setFilter} projects={projects} />
          <HeaderLink label="New chat" onClick={close} exact to="/">
            <SquarePen />
          </HeaderLink>
        </div>
      </SidebarHeader>
      <SidebarContent viewportClassName="scroll-fade-y">
        <SidebarGroup>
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
      <SidebarFooter className="flex-row items-center gap-1">
        <AccountSwitcher onNavigate={close} />
        <InboxButton
          onOpen={() => {
            close()
            openInbox()
          }}
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Usage"
              onClick={() => {
                close()
                openUsage()
              }}
            >
              <ChartColumn />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Usage</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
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

function InboxButton({ onOpen }: { readonly onOpen: () => void }) {
  const count = usePendingApprovals().length
  const label = count === 0 ? "Inbox" : `Inbox: ${count} waiting for you`
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative ml-auto"
          aria-label={label}
          onClick={onOpen}
        >
          <Inbox />
          {count > 0 && (
            <span className="absolute top-1 right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-warning px-0.5 text-[0.625rem] leading-none font-semibold text-warning-foreground tabular-nums">
              {count > 9 ? "9+" : count}
            </span>
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function HeaderLink({
  to,
  label,
  exact = false,
  onClick,
  children,
}: {
  readonly to: "/"
  readonly label: string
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
      <TooltipContent>{label}</TooltipContent>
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
  const { sessionId: activeId } = useParams({ strict: false })

  const byId = useMemo(
    () => new Map(projects.map((project) => [project.id, project] as const)),
    [projects],
  )

  if (!AsyncResult.isSuccess(sessions)) {
    return AsyncResult.isFailure(sessions) ? (
      <p className="px-2 text-xs text-muted-foreground">Could not load conversations.</p>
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
  if (shown.length === 0) {
    const narrowed = query.trim() !== "" || !isDefaultFilter(filter)
    return narrowed ? (
      <div className="flex flex-col items-start gap-1 px-2 text-xs text-muted-foreground">
        <p>No conversations match.</p>
        <Button variant="link" size="xs" className="h-auto p-0" onClick={onReset}>
          Clear search and filters
        </Button>
      </div>
    ) : (
      <p className="px-2 text-xs text-muted-foreground">
        No conversations yet. Start one with New chat.
      </p>
    )
  }
  return (
    <SidebarMenu className="gap-0.5">
      {threadTree(shown).map(({ thread, thread: { session, project }, depth }) => (
        <SidebarMenuItem
          key={session.id}
          style={depth === 0 ? undefined : { marginLeft: `${depth * 0.75}rem` }}
          className={cn(depth > 0 && "border-l border-sidebar-border pl-1")}
        >
          <ThreadLink
            session={session}
            project={project}
            active={session.id === activeId}
            onNavigate={onNavigate}
            attention={childAttention(session.id, sessions.value)}
            hit={matchesQuery(thread, query) ? undefined : messages.get(session.id)}
          />
          {session.status !== "ended" && (
            <EndSessionButton
              session={session}
              className="absolute top-1 right-1.5 bg-sidebar-accent opacity-0 transition-opacity group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 pointer-coarse:opacity-100"
            />
          )}
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  )
}
