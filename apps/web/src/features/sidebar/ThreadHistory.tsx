import { useAtomValue } from "@effect/atom-react"
import type { Project } from "@humanity/contracts"
import { useParams } from "@tanstack/react-router"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { ChevronDown } from "lucide-react"
import { useId, useState } from "react"
import { Button } from "@/components/ui/button"
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { allSessionsAtom } from "@/features/session/atoms"
import {
  matchesQuery,
  type MessageMatches,
  selectHistory,
  type ThreadFilter,
} from "./threadFilter.ts"
import { ArchiveThreadButton } from "./ArchiveThreadButton.tsx"
import { ThreadLink } from "./ThreadLink.tsx"
import { RenamableThread } from "./ThreadRename.tsx"
import { useThreadMenu } from "./ThreadMenu.tsx"
import { useDropTarget, useThreadDrag } from "./threadDrag.ts"
import type { MouseEvent, ReactNode } from "react"
import type { Session } from "@humanity/contracts"

const FIRST_PAGE = 10
const NEXT_PAGE = 25

const DIVIDER_BUTTON =
  "w-full gap-3 px-2 font-normal text-muted-foreground hover:bg-transparent hover:text-foreground dark:hover:bg-transparent"

export function ThreadHistory({
  projects,
  query,
  messages,
  filter,
  onNavigate,
}: {
  readonly projects: ReadonlyArray<Project>
  readonly query: string
  readonly messages: MessageMatches
  readonly filter: ThreadFilter
  readonly onNavigate: () => void
}) {
  const sessions = useAtomValue(allSessionsAtom)
  const { sessionId: activeId } = useParams({ strict: false })
  const [open, setOpen] = useState(false)
  const [limit, setLimit] = useState(FIRST_PAGE)
  const listId = useId()
  const menu = useThreadMenu()
  const drop = useDropTarget({ kind: "archived" })

  if (!AsyncResult.isSuccess(sessions)) return null

  const threads = sessions.value.flatMap((session) => {
    const project = projects.find((candidate) => candidate.id === session.projectId)
    return project === undefined ? [] : [{ session, project }]
  })
  const anyArchived = threads.some(
    ({ session }) => session.status === "ended" || session.archivedAt != null,
  )
  if (!anyArchived && !drop.accepts) return null
  const ended = selectHistory(threads, query, filter, messages)
  const shown = ended.slice(0, limit)
  const remaining = ended.length - shown.length

  return (
    <SidebarGroup className="mt-auto px-3" {...drop.props}>
      <Button
        variant="ghost"
        size="sm"
        className={cn(
          DIVIDER_BUTTON,
          drop.accepts && "outline-1 outline-sidebar-border outline-dashed",
          drop.over && "bg-sidebar-accent text-foreground outline-sidebar-ring",
        )}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((current) => !current)}
      >
        Archived
        <span className="tabular-nums">{ended.length}</span>
        <span className="sr-only"> threads</span>
        <span aria-hidden className="h-px flex-1 bg-border" />
        <ChevronDown className={cn("transition-transform", !open && "-rotate-90")} />
      </Button>
      {open && (
        <SidebarGroupContent id={listId} className="pt-1">
          {ended.length === 0 ? (
            <p className="px-2 py-1 text-xs text-muted-foreground">
              {anyArchived
                ? "No ended or archived threads match."
                : "No ended or archived threads yet."}
            </p>
          ) : (
            <SidebarMenu className="gap-0.5">
              {shown.map((thread) => (
                <DraggableItem
                  key={thread.session.id}
                  session={thread.session}
                  onContextMenu={(event) => menu.open(event, thread.session)}
                >
                  <ThreadLink
                    session={thread.session}
                    project={thread.project}
                    active={thread.session.id === activeId}
                    onNavigate={onNavigate}
                    hit={matchesQuery(thread, query) ? undefined : messages.get(thread.session.id)}
                    inArchive
                  />
                </DraggableItem>
              ))}
            </SidebarMenu>
          )}
          {remaining > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className={cn(DIVIDER_BUTTON, "mt-0.5")}
              onClick={() => setLimit((current) => current + NEXT_PAGE)}
            >
              Show {Math.min(NEXT_PAGE, remaining)} more
              <span aria-hidden className="h-px flex-1 bg-border" />
              <ChevronDown />
            </Button>
          )}
          {menu.element}
        </SidebarGroupContent>
      )}
    </SidebarGroup>
  )
}

function DraggableItem({
  session,
  onContextMenu,
  children,
}: {
  readonly session: Session
  readonly onContextMenu: (event: MouseEvent) => void
  readonly children: ReactNode
}) {
  const drag = useThreadDrag(session)
  return (
    <SidebarMenuItem {...drag} className="data-dragging:opacity-40" onContextMenu={onContextMenu}>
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
