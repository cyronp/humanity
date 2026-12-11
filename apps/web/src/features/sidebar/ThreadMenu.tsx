import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Archive, ArchiveRestore, Check, FolderInput, Pin, PinOff, Plus } from "lucide-react"
import { type MouseEvent, type ReactNode, useState } from "react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { setArchivedAtom, setPinnedAtom } from "@/features/session/atoms"
import { describeCause } from "@/lib/errors"
import {
  groupNamingAtom,
  setSidebarGroupAtom,
  sidebarGroupsAtom,
  threadFilterAtom,
} from "./atoms.ts"
import { groupChoices } from "./sidebarGroups.ts"
import { storeFilter } from "./threadFilter.ts"

interface MenuState {
  readonly x: number
  readonly y: number
  readonly session: Session
}

export const useThreadMenu = (): {
  readonly open: (event: MouseEvent, session: Session) => void
  readonly element: ReactNode
} => {
  const [menu, setMenu] = useState<MenuState>()
  const [error, setError] = useState<string>()
  const pin = useAtomSet(setPinnedAtom, { mode: "promiseExit" })
  const archive = useAtomSet(setArchivedAtom, { mode: "promiseExit" })
  const moveTo = useAtomSet(setSidebarGroupAtom, { mode: "promiseExit" })
  const groupsResult = useAtomValue(sidebarGroupsAtom)
  const setNaming = useAtomSet(groupNamingAtom)
  const [filter, setFilter] = useAtom(threadFilterAtom)
  const choices = groupChoices(AsyncResult.isSuccess(groupsResult) ? groupsResult.value : [])
  const report = (exit: Exit.Exit<unknown, unknown>) =>
    setError(Exit.isFailure(exit) ? describeCause(exit.cause) : undefined)

  const open = (event: MouseEvent, session: Session) => {
    if (session.status === "ended") return
    event.preventDefault()
    setError(undefined)
    setMenu({ x: event.clientX, y: event.clientY, session })
  }

  const element = (
    <>
      {menu !== undefined && (
        <DropdownMenu open onOpenChange={(next) => !next && setMenu(undefined)}>
          <DropdownMenuTrigger asChild>
            <span
              aria-hidden="true"
              className="fixed size-0"
              style={{ left: menu.x, top: menu.y }}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" onCloseAutoFocus={(event) => event.preventDefault()}>
            <DropdownMenuItem
              onSelect={() =>
                void pin({
                  payload: { sessionId: menu.session.id, pinned: menu.session.pinnedAt == null },
                }).then(report)
              }
            >
              {menu.session.pinnedAt == null ? <Pin /> : <PinOff />}
              {menu.session.pinnedAt == null ? "Pin" : "Unpin"}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() =>
                void archive({
                  payload: {
                    sessionId: menu.session.id,
                    archived: menu.session.archivedAt == null,
                  },
                }).then(report)
              }
            >
              {menu.session.archivedAt == null ? <Archive /> : <ArchiveRestore />}
              {menu.session.archivedAt == null ? "Archive" : "Unarchive"}
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <FolderInput />
                Move to group
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
                {choices.map(({ group, depth }) => (
                  <DropdownMenuItem
                    key={group.id}
                    style={{ paddingLeft: `${0.5 + depth * 0.875}rem` }}
                    onSelect={() =>
                      void moveTo({
                        payload: { sessionId: menu.session.id, groupId: group.id },
                      }).then(report)
                    }
                  >
                    <span
                      className={depth === 0 ? "min-w-0 truncate font-medium" : "min-w-0 truncate"}
                    >
                      {group.name}
                    </span>
                    {menu.session.sidebarGroupId === group.id && <Check className="ml-auto" />}
                  </DropdownMenuItem>
                ))}
                {choices.length > 0 && <DropdownMenuSeparator />}
                <DropdownMenuItem
                  onSelect={() => {
                    if (filter.groupBy !== "none") {
                      const next = { ...filter, groupBy: "none" as const }
                      setFilter(next)
                      storeFilter(next)
                    }
                    setNaming({ mode: "new", parentId: null, sessionId: menu.session.id })
                  }}
                >
                  <Plus />
                  New group…
                </DropdownMenuItem>
                {menu.session.sidebarGroupId != null && (
                  <DropdownMenuItem
                    onSelect={() =>
                      void moveTo({
                        payload: { sessionId: menu.session.id, groupId: null },
                      }).then(report)
                    }
                  >
                    Take out of its group
                  </DropdownMenuItem>
                )}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {error !== undefined && (
        <p role="alert" className="px-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </>
  )
  return { open, element }
}
