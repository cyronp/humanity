import { useAtom, useAtomSet } from "@effect/atom-react"
import {
  MAX_SIDEBAR_GROUP_DEPTH,
  MAX_SIDEBAR_GROUP_NAME,
  type SessionId,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { ChevronDown, Ellipsis, Plus } from "lucide-react"
import { type ReactNode, useRef, useState } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { forRuns } from "@/features/compare/useRuns"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import {
  addSidebarGroupAtom,
  closedGroupsAtom,
  groupNamingAtom,
  removeSidebarGroupAtom,
  renameSidebarGroupAtom,
  setSidebarGroupAtom,
} from "./atoms.ts"
import { descendantIds, type GroupNode, type RowsOf, storeClosedGroups } from "./sidebarGroups.ts"
import { useDropTarget } from "./threadDrag.ts"
import { ThreadList, useMinimalRows } from "./ThreadList.tsx"
import type { ThreadNode } from "./threadTree.ts"
import { Expand } from "@/components/motion/Expand"

const NESTED = "ml-[15px] flex flex-col gap-0.5 border-l border-sidebar-border pl-1.5"

export function SidebarGroupTree({
  nodes,
  rowsOf,
  renderThread,
}: {
  readonly nodes: ReadonlyArray<GroupNode>
  readonly rowsOf: RowsOf
  readonly renderThread: (node: ThreadNode) => ReactNode
}) {
  const minimal = useMinimalRows()
  const [naming, setNaming] = useAtom(groupNamingAtom)
  const [error, setError] = useState<string>()
  const add = useAtomSet(addSidebarGroupAtom, { mode: "promiseExit" })
  const move = useAtomSet(setSidebarGroupAtom, { mode: "promiseExit" })

  const create = async (
    name: string,
    parentId: string | null,
    sessionId: SessionId | undefined,
  ) => {
    const created = await add({
      payload: { name, parentId },
      reactivityKeys: [keys.sidebarGroups],
    })
    if (Exit.isFailure(created)) return setError(describeCause(created.cause))
    setError(undefined)
    if (sessionId === undefined) return
    const moved = await forRuns(sessionId, (runId) =>
      move({ payload: { sessionId: runId, groupId: created.value.id } }),
    )
    if (Exit.isFailure(moved)) setError(describeCause(moved.cause))
  }

  const newInput = (parentId: string | null) =>
    naming?.mode === "new" && naming.parentId === parentId ? (
      <GroupNameInput
        initial=""
        onDone={(name) => {
          setNaming(undefined)
          if (name !== undefined) void create(name, parentId, naming.sessionId)
        }}
      />
    ) : null

  return (
    <div className={cn("flex flex-col", !minimal && "pb-5")}>
      <div className="flex items-center px-2 pt-2 pb-1">
        <p className="text-xs font-medium text-muted-foreground">Groups</p>
        <Hint label="New group">
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto size-6 text-muted-foreground"
            aria-label="New group"
            onClick={() => setNaming({ mode: "new", parentId: null })}
          >
            <Plus className="size-3.5" />
          </Button>
        </Hint>
      </div>
      <div className="flex flex-col gap-0.5">
        {nodes.map((node) => (
          <GroupBlock
            key={node.group.id}
            node={node}
            rowsOf={rowsOf}
            renderThread={renderThread}
            newInput={newInput}
            onError={setError}
          />
        ))}
        {newInput(null)}
      </div>
      {error !== undefined && (
        <p role="alert" className="px-2 pt-1 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

function GroupBlock({
  node,
  rowsOf,
  renderThread,
  newInput,
  onError,
}: {
  readonly node: GroupNode
  readonly rowsOf: RowsOf
  readonly renderThread: (node: ThreadNode) => ReactNode
  readonly newInput: (parentId: string | null) => ReactNode
  readonly onError: (message: string | undefined) => void
}) {
  const [closed, setClosed] = useAtom(closedGroupsAtom)
  const [naming, setNaming] = useAtom(groupNamingAtom)
  const [menuOpen, setMenuOpen] = useState(false)
  const rename = useAtomSet(renameSidebarGroupAtom, { mode: "promiseExit" })
  const remove = useAtomSet(removeSidebarGroupAtom, { mode: "promiseExit" })
  const { group } = node
  const addingInside = naming?.mode === "new" && naming.parentId === group.id
  const open = !closed.has(group.id) || addingInside
  const renaming = naming?.mode === "rename" && naming.groupId === group.id
  const inner = descendantIds(node)
  const drop = useDropTarget({ kind: "group", groupId: group.id })

  const setClosedIds = (ids: ReadonlyArray<string>, close: boolean) => {
    const next = new Set(closed)
    for (const id of ids) {
      if (close) next.add(id)
      else next.delete(id)
    }
    setClosed(next)
    storeClosedGroups(next)
  }
  const report = (exit: Exit.Exit<unknown, unknown>) =>
    onError(Exit.isFailure(exit) ? describeCause(exit.cause) : undefined)

  return (
    <div className="flex flex-col" {...drop.props}>
      {renaming ? (
        <GroupNameInput
          initial={group.name}
          onDone={(name) => {
            setNaming(undefined)
            if (name !== undefined && name !== group.name) {
              void rename({
                payload: { groupId: group.id, name },
                reactivityKeys: [keys.sidebarGroups],
              }).then(report)
            }
          }}
        />
      ) : (
        <div
          data-motion-key={`group:${group.id}`}
          className={cn(
            "group/sidebar-group relative flex h-8 items-center rounded-md text-2sm hover:bg-sidebar-accent",
            drop.over && "bg-sidebar-accent outline-1 outline-sidebar-ring outline-dashed",
          )}
          onContextMenu={(event) => {
            event.preventDefault()
            setMenuOpen(true)
          }}
        >
          <button
            type="button"
            aria-expanded={open}
            className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md pr-14 pl-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            onClick={() => setClosedIds([group.id], open)}
          >
            <ChevronDown
              aria-hidden="true"
              className={cn(
                "size-3.5 shrink-0 text-muted-foreground transition-transform",
                !open && "-rotate-90",
              )}
            />
            <span className="truncate font-semibold">{group.name}</span>
            {!open && node.waiting > 0 && (
              <span className="shrink-0 text-xs text-warning">{node.waiting} waiting</span>
            )}
            {!open && node.stopped > 0 && (
              <span className="shrink-0 text-xs text-destructive">{node.stopped} stopped</span>
            )}
            {!open && node.failing > 0 && (
              <span className="shrink-0 text-xs text-destructive">{node.failing} failing</span>
            )}
          </button>
          <span
            aria-label={`${node.count} ${node.count === 1 ? "thread" : "threads"}`}
            className="pointer-events-none absolute right-2 text-xs text-muted-foreground tabular-nums group-focus-within/sidebar-group:opacity-0 group-hover/sidebar-group:opacity-0"
          >
            {node.count}
          </span>
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <Hint label="More">
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Actions for ${group.name}`}
                  className="absolute right-1 size-6 opacity-0 group-focus-within/sidebar-group:opacity-100 group-hover/sidebar-group:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
                >
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
            </Hint>
            <DropdownMenuContent align="end" onCloseAutoFocus={(event) => event.preventDefault()}>
              <DropdownMenuItem onSelect={() => setNaming({ mode: "rename", groupId: group.id })}>
                Rename
              </DropdownMenuItem>
              {node.depth + 1 < MAX_SIDEBAR_GROUP_DEPTH && (
                <DropdownMenuItem onSelect={() => setNaming({ mode: "new", parentId: group.id })}>
                  New group inside
                </DropdownMenuItem>
              )}
              {inner.length > 0 && (
                <DropdownMenuItem onSelect={() => setClosedIds(inner, true)}>
                  Close every group inside
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() =>
                  void remove({
                    payload: { groupId: group.id },
                    reactivityKeys: [keys.sidebarGroups],
                  }).then(report)
                }
              >
                Delete group
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      {(node.groups.length > 0 || node.threads.length > 0 || addingInside) && (
        <Expand open={open}>
          <div className="pt-0.5">
            <div className={NESTED}>
              {node.groups.map((child) => (
                <GroupBlock
                  key={child.group.id}
                  node={child}
                  rowsOf={rowsOf}
                  renderThread={renderThread}
                  newInput={newInput}
                  onError={onError}
                />
              ))}
              {newInput(group.id)}
              {node.threads.length > 0 && (
                <ThreadList>{rowsOf(node.threads).map(renderThread)}</ThreadList>
              )}
            </div>
          </div>
        </Expand>
      )}
    </div>
  )
}

function GroupNameInput({
  initial,
  onDone,
}: {
  readonly initial: string
  readonly onDone: (name: string | undefined) => void
}) {
  const done = useRef(false)
  const finish = (name: string | undefined) => {
    if (done.current) return
    done.current = true
    const trimmed = name?.trim()
    onDone(trimmed === undefined || trimmed === "" ? undefined : trimmed)
  }
  return (
    <div className="flex h-8 items-center gap-1.5 border border-ring bg-background px-2 smooth-12">
      <ChevronDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      <input
        autoFocus
        aria-label="Group name"
        defaultValue={initial}
        maxLength={MAX_SIDEBAR_GROUP_NAME}
        placeholder="Name the group"
        className="min-w-0 flex-1 bg-transparent text-2sm font-medium outline-none placeholder:font-normal placeholder:text-muted-foreground"
        onFocus={(event) => event.currentTarget.select()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault()
            finish(event.currentTarget.value)
          } else if (event.key === "Escape") {
            event.preventDefault()
            event.stopPropagation()
            finish(undefined)
          }
        }}
        onBlur={(event) => finish(event.currentTarget.value)}
      />
    </div>
  )
}
