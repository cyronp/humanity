import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  CLI_RESUME_ARGS,
  formatSpan,
  PROVIDER_NAMES,
  type Session,
  type TimeSpent,
} from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  Archive,
  ArchiveRestore,
  Check,
  CircleDot,
  Circle,
  Columns2,
  Columns3,
  Copy,
  FolderInput,
  History,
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
import { useSidebar } from "@/components/ui/sidebar"
import {
  handToCliAtom,
  setArchivedAtom,
  setPinnedAtom,
  setUnreadAtom,
  timeSpentAtom,
} from "@/features/session/atoms"
import { openReplay } from "@/features/replay/atoms"
import { showCompare } from "@/features/compare/compare"
import { forRuns } from "@/features/compare/useRuns"
import { roomForTwo, useOpenBeside } from "@/features/panes/openBeside"
import { useShownThreads } from "@/features/panes/shownThreads"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { openTerminalDock, showTerminal } from "@/features/terminal/showTerminal"
import { copyToClipboard } from "@/lib/clipboard"
import { describeCause } from "@/lib/errors"
import { isMac, shortcutLabel } from "@/lib/shortcuts"
import { useTool } from "@/features/workflow/useWorkflow"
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

/** What a thread's menu can do, for every place that opens one. */
export const useThreadActions = ({
  afterClose,
  onRename,
}: {
  readonly afterClose: (run: () => void) => void
  readonly onRename: (session: Session) => void
}) => {
  const [error, setError] = useState<string>()
  const [deleting, setDeleting] = useState<Session>()
  const pin = useAtomSet(setPinnedAtom, { mode: "promiseExit" })
  const archive = useAtomSet(setArchivedAtom, { mode: "promiseExit" })
  const setUnread = useAtomSet(setUnreadAtom, { mode: "promiseExit" })
  const moveTo = useAtomSet(setSidebarGroupAtom, { mode: "promiseExit" })
  const handToCli = useAtomSet(handToCliAtom, { mode: "promiseExit" })
  const groupsResult = useAtomValue(sidebarGroupsAtom)
  const setNaming = useAtomSet(groupNamingAtom)
  const [filter, setFilter] = useAtom(threadFilterAtom)
  const navigate = useNavigate()
  const { isFloating, setOpen, setOpenFloating } = useSidebar()
  const shownThreads = useShownThreads()
  const openBeside = useOpenBeside()
  const choices = groupChoices(AsyncResult.isSuccess(groupsResult) ? groupsResult.value : [])
  const report = (exit: Exit.Exit<unknown, unknown>) =>
    setError(Exit.isFailure(exit) ? describeCause(exit.cause) : undefined)

  const run = (action: MenuAction, session: Session) => {
    const ended = session.status === "ended"
    switch (action) {
      case "pin":
        if (ended) return false
        void forRuns(session.id, (sessionId) =>
          pin({ payload: { sessionId, pinned: session.pinnedAt == null } }),
        ).then(report)
        return true
      case "unread": {
        const unread = session.unreadAt == null
        if (unread && shownThreads.includes(session.id)) keepUnread(session.id)
        void (
          unread
            ? setUnread({ payload: { sessionId: session.id, unread } })
            : forRuns(session.id, (sessionId) => setUnread({ payload: { sessionId, unread } }))
        ).then(report)
        return true
      }
      case "rename":
        afterClose(() => onRename(session))
        return true
      case "archive":
        void forRuns(session.id, (sessionId) =>
          archive({ payload: { sessionId, archived: !isShelved(session) } }),
        ).then(report)
        return true
      case "delete":
        afterClose(() => setDeleting(session))
        return true
    }
  }

  const onKeyDown = (event: KeyboardEvent, session: Session, close: () => void) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const action = ACTION_KEYS[event.key.toLowerCase()]
    if (action === undefined) return
    event.preventDefault()
    if (run(action, session)) close()
  }

  const goTo = (session: Session) =>
    void navigate({
      to: "/projects/$projectId/sessions/$sessionId",
      params: { projectId: session.projectId, sessionId: session.id },
    })

  const openTerminal = (session: Session) => {
    openTerminalDock(session.id)
    goTo(session)
  }

  const replays = useTool("replay")
  const continueInCli = async (session: Session) => {
    openTerminal(session)
    const exit = await handToCli({ payload: { sessionId: session.id } })
    report(exit)
    if (Exit.isSuccess(exit)) showTerminal(session.id, exit.value.id)
  }

  const items = (session: Session): ReactNode => (
    <>
      {session.branch !== "" && (
        <DropdownMenuItem onSelect={() => void copyToClipboard(session.branch)}>
          <Copy />
          Copy branch name
        </DropdownMenuItem>
      )}
      {replays && (
        <DropdownMenuItem
          onSelect={() =>
            afterClose(() => {
              openReplay({ sessionId: session.id })
              goTo(session)
            })
          }
        >
          <History />
          Replay
        </DropdownMenuItem>
      )}
      {session.groupId != null && (
        <DropdownMenuItem
          onSelect={() => afterClose(() => showCompare(session.groupId ?? "", session.id))}
        >
          <Columns3 />
          Compare runs
        </DropdownMenuItem>
      )}
      {shownThreads.length > 0 && !shownThreads.includes(session.id) && roomForTwo() && (
        <DropdownMenuItem onSelect={() => openBeside(session)}>
          <Columns2 />
          Open beside
          <DropdownMenuShortcut className="tracking-normal">
            {shortcutLabel("thread.beside")}
          </DropdownMenuShortcut>
        </DropdownMenuItem>
      )}
      {session.status !== "ended" && (
        <>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <SquareArrowOutUpRight />
              Open in
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem
                title="Opens the thread's terminals, in its folder and branch."
                onSelect={() => openTerminal(session)}
              >
                <SquareTerminal />
                Integrated terminal
              </DropdownMenuItem>
              {CLI_RESUME_ARGS[session.provider] !== undefined && (
                <DropdownMenuItem
                  disabled={
                    session.sdkSessionId === null ||
                    session.status === "running" ||
                    session.status === "waiting_for_human"
                  }
                  title={
                    session.sdkSessionId === null
                      ? "Send this thread a message first: it has no session to continue yet."
                      : `Continues this thread's session in ${PROVIDER_NAMES[session.provider]}, in a terminal of the thread. What you do there shows in the thread, and quitting it brings the thread back.`
                  }
                  onSelect={() => void continueInCli(session)}
                >
                  <ProviderIcon provider={session.provider} />
                  {PROVIDER_NAMES[session.provider]} CLI
                </DropdownMenuItem>
              )}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
        </>
      )}
      {session.status !== "ended" && (
        <DropdownMenuItem onSelect={() => run("pin", session)}>
          {session.pinnedAt == null ? <Pin /> : <PinOff />}
          {session.pinnedAt == null ? "Pin" : "Unpin"}
          <DropdownMenuShortcut>P</DropdownMenuShortcut>
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={() => run("unread", session)}>
        {session.unreadAt == null ? <CircleDot /> : <Circle />}
        {session.unreadAt == null ? "Mark as unread" : "Mark as read"}
        <DropdownMenuShortcut>U</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => run("rename", session)}>
        <Pencil />
        Rename
        <DropdownMenuShortcut>R</DropdownMenuShortcut>
      </DropdownMenuItem>
      {session.status !== "ended" && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <FolderInput />
              Move to group
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-80">
              <DropdownMenuItem
                onSelect={() => {
                  if (!showsOwnGroups(filter.groupBy)) {
                    const next = { ...filter, groupBy: DEFAULT_THREAD_FILTER.groupBy }
                    setFilter(next)
                    storeFilter(next)
                  }
                  if (isFloating) setOpenFloating(true)
                  else setOpen(true)
                  afterClose(() =>
                    setNaming({ mode: "new", parentId: null, sessionId: session.id }),
                  )
                }}
              >
                <Plus />
                New group…
              </DropdownMenuItem>
              {choices.length > 0 && <DropdownMenuSeparator />}
              {choices.map(({ group, depth }) => (
                <DropdownMenuItem
                  key={group.id}
                  style={{ paddingLeft: `${0.625 + depth * 0.875}rem` }}
                  onSelect={() =>
                    void forRuns(session.id, (sessionId) =>
                      moveTo({ payload: { sessionId, groupId: group.id } }),
                    ).then(report)
                  }
                >
                  <span
                    className={depth === 0 ? "min-w-0 truncate font-medium" : "min-w-0 truncate"}
                  >
                    {group.name}
                  </span>
                  {session.sidebarGroupId === group.id && <Check className="ml-auto" />}
                </DropdownMenuItem>
              ))}
              {session.sidebarGroupId != null && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() =>
                      void forRuns(session.id, (sessionId) =>
                        moveTo({ payload: { sessionId, groupId: null } }),
                      ).then(report)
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
      <DropdownMenuItem onSelect={() => run("archive", session)}>
        {isShelved(session) ? <ArchiveRestore /> : <Archive />}
        {isShelved(session) ? "Unarchive" : "Archive"}
        <DropdownMenuShortcut>A</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuItem variant="destructive" onSelect={() => run("delete", session)}>
        <Trash2 />
        Delete
        <DropdownMenuShortcut className="tracking-normal">
          {isMac() ? "⌫" : "Backspace"}
        </DropdownMenuShortcut>
      </DropdownMenuItem>
    </>
  )

  const dialogs = (
    <>
      <DeleteThreadDialog session={deleting} onClose={() => setDeleting(undefined)} />
      {error !== undefined && (
        <p role="alert" className="px-2 text-xs text-destructive">
          {error}
        </p>
      )}
    </>
  )
  return { items, dialogs, onKeyDown, clearError: () => setError(undefined) }
}

export const useThreadMenu = (): {
  readonly open: (event: MouseEvent, session: Session) => void
  readonly element: ReactNode
} => {
  const [menu, setMenu] = useState<MenuState>()
  const [time, setTime] = useState<{ readonly sessionId: string; readonly spent: TimeSpent }>()
  const loadTime = useAtomSet(timeSpentAtom, { mode: "promiseExit" })
  const setRenaming = useAtomSet(threadRenamingAtom)
  const actions = useThreadActions({
    afterClose: afterMenuCloses,
    onRename: (session) => setRenaming(session.id),
  })

  const open = (event: MouseEvent, session: Session) => {
    event.preventDefault()
    actions.clearError()
    setMenu({ x: event.clientX, y: event.clientY, session })
    void loadTime({ payload: { sessionId: session.id } }).then((exit) => {
      if (Exit.isSuccess(exit)) setTime({ sessionId: session.id, spent: exit.value })
    })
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
            onKeyDown={(event) => actions.onKeyDown(event, menu.session, () => setMenu(undefined))}
          >
            {actions.items(menu.session)}
            {time?.sessionId === menu.session.id && (
              <>
                <DropdownMenuSeparator />
                <p className="px-2.5 py-1.5 text-xs text-muted-foreground">
                  Worked {formatSpan(time.spent.workingMs)}, waited on you{" "}
                  {formatSpan(time.spent.waitingMs)}
                </p>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {actions.dialogs}
    </>
  )
  return { open, element }
}
