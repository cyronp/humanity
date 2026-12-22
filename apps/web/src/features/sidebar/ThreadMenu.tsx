import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import { CLI_RESUME_ARGS, PROVIDER_NAMES, type Session } from "@humanity/contracts"
import { useNavigate, useParams } from "@tanstack/react-router"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  Archive,
  ArchiveRestore,
  Check,
  CircleDot,
  Circle,
  FolderInput,
  Pencil,
  Pin,
  PinOff,
  Plus,
  SquareArrowOutUpRight,
  SquareTerminal,
  Trash2,
} from "lucide-react"
import { type KeyboardEvent, type MouseEvent, type ReactNode, useState } from "react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  handToCliAtom,
  setArchivedAtom,
  setPinnedAtom,
  setUnreadAtom,
} from "@/features/session/atoms"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { openTerminalDock, showTerminal } from "@/features/terminal/showTerminal"
import { describeCause } from "@/lib/errors"
import { isMac } from "@/lib/shortcuts"
import {
  groupNamingAtom,
  setSidebarGroupAtom,
  sidebarGroupsAtom,
  threadFilterAtom,
  threadRenamingAtom,
} from "./atoms.ts"
import { isShelved } from "./ArchiveThreadButton.tsx"
import { DeleteThreadDialog } from "./DeleteThreadDialog.tsx"
import { groupChoices, showsOwnGroups } from "./sidebarGroups.ts"
import { DEFAULT_THREAD_FILTER, storeFilter } from "./threadFilter.ts"
import { keepUnread } from "./unread.ts"

interface MenuState {
  readonly x: number
  readonly y: number
  readonly session: Session
}

type MenuAction = "pin" | "unread" | "rename" | "archive" | "delete"

const ACTION_KEYS: Readonly<Record<string, MenuAction>> = {
  p: "pin",
  u: "unread",
  r: "rename",
  a: "archive",
  backspace: "delete",
  delete: "delete",
}

const afterMenuCloses = (run: () => void) => void window.setTimeout(run, 0)

export const useThreadMenu = (): {
  readonly open: (event: MouseEvent, session: Session) => void
  readonly element: ReactNode
} => {
  const [menu, setMenu] = useState<MenuState>()
  const [error, setError] = useState<string>()
  const [deleting, setDeleting] = useState<Session>()
  const pin = useAtomSet(setPinnedAtom, { mode: "promiseExit" })
  const archive = useAtomSet(setArchivedAtom, { mode: "promiseExit" })
  const setUnread = useAtomSet(setUnreadAtom, { mode: "promiseExit" })
  const moveTo = useAtomSet(setSidebarGroupAtom, { mode: "promiseExit" })
  const handToCli = useAtomSet(handToCliAtom, { mode: "promiseExit" })
  const setRenaming = useAtomSet(threadRenamingAtom)
  const groupsResult = useAtomValue(sidebarGroupsAtom)
  const setNaming = useAtomSet(groupNamingAtom)
  const [filter, setFilter] = useAtom(threadFilterAtom)
  const navigate = useNavigate()
  const { sessionId: activeId } = useParams({ strict: false })
  const choices = groupChoices(AsyncResult.isSuccess(groupsResult) ? groupsResult.value : [])
  const report = (exit: Exit.Exit<unknown, unknown>) =>
    setError(Exit.isFailure(exit) ? describeCause(exit.cause) : undefined)

  const open = (event: MouseEvent, session: Session) => {
    event.preventDefault()
    setError(undefined)
    setMenu({ x: event.clientX, y: event.clientY, session })
  }

  const run = (action: MenuAction, session: Session) => {
    const ended = session.status === "ended"
    switch (action) {
      case "pin":
        if (ended) return false
        void pin({ payload: { sessionId: session.id, pinned: session.pinnedAt == null } }).then(
          report,
        )
        return true
      case "unread": {
        const unread = session.unreadAt == null
        if (unread && session.id === activeId) keepUnread(session.id)
        void setUnread({ payload: { sessionId: session.id, unread } }).then(report)
        return true
      }
      case "rename":
        afterMenuCloses(() => setRenaming(session.id))
        return true
      case "archive":
        void archive({
          payload: { sessionId: session.id, archived: !isShelved(session) },
        }).then(report)
        return true
      case "delete":
        afterMenuCloses(() => setDeleting(session))
        return true
    }
  }

  const onKeyDown = (event: KeyboardEvent, session: Session) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const action = ACTION_KEYS[event.key.toLowerCase()]
    if (action === undefined) return
    event.preventDefault()
    if (run(action, session)) setMenu(undefined)
  }

  const goTo = (session: Session) =>
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId: session.projectId, sessionId: session.id },
    })

  const openTerminal = (session: Session) => {
    openTerminalDock()
    goTo(session)
  }

  const continueInCli = async (session: Session) => {
    openTerminal(session)
    const exit = await handToCli({ payload: { sessionId: session.id } })
    report(exit)
    if (Exit.isSuccess(exit)) showTerminal(exit.value.id)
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
          <DropdownMenuContent
            align="start"
            className="min-w-52"
            onCloseAutoFocus={(event) => event.preventDefault()}
            onKeyDown={(event) => onKeyDown(event, menu.session)}
          >
            {menu.session.status !== "ended" && (
              <>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <SquareArrowOutUpRight />
                    Open in
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>
                    <DropdownMenuItem
                      title="Opens the thread's terminals, in its folder and branch."
                      onSelect={() => openTerminal(menu.session)}
                    >
                      <SquareTerminal />
                      Integrated terminal
                    </DropdownMenuItem>
                    {CLI_RESUME_ARGS[menu.session.provider] !== undefined && (
                      <DropdownMenuItem
                        disabled={
                          menu.session.sdkSessionId === null ||
                          menu.session.status === "running" ||
                          menu.session.status === "waiting_for_human"
                        }
                        title={
                          menu.session.sdkSessionId === null
                            ? "Send this thread a message first: it has no session to continue yet."
                            : `Continues this thread's session in ${PROVIDER_NAMES[menu.session.provider]}, in a terminal of the thread. What you do there shows in the thread, and quitting it brings the thread back.`
                        }
                        onSelect={() => void continueInCli(menu.session)}
                      >
                        <ProviderIcon provider={menu.session.provider} />
                        {PROVIDER_NAMES[menu.session.provider]} CLI
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
              </>
            )}
            {menu.session.status !== "ended" && (
              <DropdownMenuItem onSelect={() => run("pin", menu.session)}>
                {menu.session.pinnedAt == null ? <Pin /> : <PinOff />}
                {menu.session.pinnedAt == null ? "Pin" : "Unpin"}
                <DropdownMenuShortcut>P</DropdownMenuShortcut>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => run("unread", menu.session)}>
              {menu.session.unreadAt == null ? <CircleDot /> : <Circle />}
              {menu.session.unreadAt == null ? "Mark as unread" : "Mark as read"}
              <DropdownMenuShortcut>U</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => run("rename", menu.session)}>
              <Pencil />
              Rename
              <DropdownMenuShortcut>R</DropdownMenuShortcut>
            </DropdownMenuItem>
            {menu.session.status !== "ended" && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>
                    <FolderInput />
                    Move to group
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
                    <DropdownMenuItem
                      onSelect={() => {
                        if (!showsOwnGroups(filter.groupBy)) {
                          const next = { ...filter, groupBy: DEFAULT_THREAD_FILTER.groupBy }
                          setFilter(next)
                          storeFilter(next)
                        }
                        setNaming({ mode: "new", parentId: null, sessionId: menu.session.id })
                      }}
                    >
                      <Plus />
                      New group…
                    </DropdownMenuItem>
                    {choices.length > 0 && <DropdownMenuSeparator />}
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
                          className={
                            depth === 0 ? "min-w-0 truncate font-medium" : "min-w-0 truncate"
                          }
                        >
                          {group.name}
                        </span>
                        {menu.session.sidebarGroupId === group.id && <Check className="ml-auto" />}
                      </DropdownMenuItem>
                    ))}
                    {menu.session.sidebarGroupId != null && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onSelect={() =>
                            void moveTo({
                              payload: { sessionId: menu.session.id, groupId: null },
                            }).then(report)
                          }
                        >
                          Take out of its group
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => run("archive", menu.session)}>
              {isShelved(menu.session) ? <ArchiveRestore /> : <Archive />}
              {isShelved(menu.session) ? "Unarchive" : "Archive"}
              <DropdownMenuShortcut>A</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => run("delete", menu.session)}>
              <Trash2 />
              Delete
              <DropdownMenuShortcut className="tracking-normal">
                {isMac() ? "⌫" : "Backspace"}
              </DropdownMenuShortcut>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <DeleteThreadDialog session={deleting} onClose={() => setDeleting(undefined)} />
      {error !== undefined && (
        <p role="alert" className="px-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </>
  )
  return { open, element }
}
