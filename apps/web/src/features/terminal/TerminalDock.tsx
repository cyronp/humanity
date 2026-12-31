import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  DEFAULT_TERMINAL_PREFERENCES,
  failedCommandMessage,
  type TerminalInfo,
  terminalSelectionMessage,
  terminalLabel,
  type TerminalOwner,
  terminalOwnerKey,
} from "@humanity/contracts"
import { cn } from "cn"
import { Cause, Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  Bot,
  Ellipsis,
  Eraser,
  History,
  MessageSquareQuote,
  MessageSquareWarning,
  Minus,
  PanelBottom,
  PanelRight,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { Hint } from "@/components/Hint"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { requestPreview } from "@/features/browser/browser"
import { usePaneOwner } from "@/features/layout/pane"
import { PaneFooter, PaneHeader, PaneWell } from "@/features/session/panel/Pane"
import { terminalLabelOf } from "@/features/chat/blocks"
import { sendToComposer, useHasComposer } from "@/features/chat/composerBus"
import { useAfterClose } from "@/lib/afterClose"
import { copyToClipboard } from "@/lib/clipboard"
import { formatElapsed, useNow } from "@/lib/elapsed"
import { controlShortcut } from "@/lib/shortcuts"
import { IconButton } from "@/components/IconButton"
import {
  closeTerminalAtom,
  lastFailedCommandAtom,
  openTerminalAtom,
  renameTerminalAtom,
  restartTerminalAtom,
  shellsAtom,
  terminalPreferencesAtom,
  terminalsAtom,
} from "./atoms.ts"
import { CommandHistoryDialog } from "./CommandHistoryDialog.tsx"
import {
  cycleTerminal,
  lastActiveTerminal,
  pickActive,
  rememberActiveTerminal,
  type TerminalPlace,
} from "./dock.ts"
import { findTerminal, type ShowTerminalRequest } from "./showTerminal.ts"
import type { TerminalCommand } from "./keys.ts"
import { hasFailed, pageOf } from "./status.ts"
import { ShellIcon } from "./ShellIcon.tsx"
import { TerminalFind } from "./TerminalFind.tsx"
import { type TerminalFileOpener, TerminalView, type TerminalViewHandle } from "./TerminalView.tsx"
import { Reorder } from "@/components/motion/Reorder"
import { useActiveInView } from "@/lib/useActiveInView"

const failureMessage = (exit: Exit.Exit<unknown, unknown>): string | undefined => {
  if (Exit.isSuccess(exit)) return undefined
  const error = Cause.squash(exit.cause)
  return error instanceof Error ? error.message : String(error)
}

export interface DockCommands {
  readonly cycle: (step: 1 | -1) => void
}

export function TerminalDock({
  owner,
  unavailable,
  files,
  place,
  onMove,
  onHide,
  commandsRef,
  newTerminalRequest,
  historyOpen,
  onHistoryOpenChange,
  showRequest,
}: {
  readonly owner: TerminalOwner
  readonly unavailable?: string | undefined
  readonly files?: TerminalFileOpener | undefined
  readonly place: TerminalPlace
  readonly onMove?: (() => void) | undefined
  readonly onHide: () => void
  readonly commandsRef: { current: DockCommands | null }
  readonly newTerminalRequest: number
  readonly historyOpen: boolean
  readonly onHistoryOpenChange: (open: boolean) => void
  readonly showRequest?: ShowTerminalRequest | undefined
}) {
  const ownerKey = terminalOwnerKey(owner)
  const ownerJson = JSON.stringify(owner)
  const result = useAtomValue(terminalsAtom(ownerJson))
  const terminals = AsyncResult.isSuccess(result) ? result.value : undefined
  const preferencesResult = useAtomValue(terminalPreferencesAtom)
  const preferences = AsyncResult.isSuccess(preferencesResult)
    ? preferencesResult.value
    : DEFAULT_TERMINAL_PREFERENCES
  const [wanted, setWanted] = useState(() => lastActiveTerminal(ownerKey))
  const [shownRequest, setShownRequest] = useState(0)
  if (showRequest !== undefined && terminals !== undefined && showRequest.nonce !== shownRequest) {
    setShownRequest(showRequest.nonce)
    const found = findTerminal(terminals, showRequest.terminal)
    if (found !== undefined) setWanted(found.id)
  }
  const active = terminals === undefined ? undefined : pickActive(terminals, wanted)
  const [error, setError] = useState<string>()
  const [finding, setFinding] = useState<TerminalViewHandle>()
  const [renaming, setRenaming] = useState<string>()
  const [menu, setMenu] = useState<{
    readonly x: number
    readonly y: number
    readonly terminal: TerminalInfo
    readonly view: TerminalViewHandle | undefined
  }>()
  const views = useRef(new Map<string, TerminalViewHandle>())
  const canOpen = unavailable === undefined
  const composerKey = owner._tag === "Home" ? undefined : ownerKey
  const hasComposer = useHasComposer(composerKey)
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const lastFailed = useAtomSet(lastFailedCommandAtom, { mode: "promiseExit" })

  const open = useAtomSet(openTerminalAtom, { mode: "promiseExit" })
  const close = useAtomSet(closeTerminalAtom, { mode: "promiseExit" })
  const restart = useAtomSet(restartTerminalAtom, { mode: "promiseExit" })
  const rename = useAtomSet(renameTerminalAtom, { mode: "promiseExit" })

  const show = useCallback(
    (terminalId: string | undefined) => {
      if (terminalId === undefined) return
      setWanted(terminalId)
      rememberActiveTerminal(ownerKey, terminalId)
    },
    [ownerKey],
  )

  const opening = useRef(false)
  const openTerminal = useCallback(
    async (shell: string | null = null) => {
      if (opening.current) return
      opening.current = true
      setError(undefined)
      const exit = await open({ payload: { owner: JSON.parse(ownerJson) as TerminalOwner, shell } })
      opening.current = false
      if (Exit.isSuccess(exit)) show(exit.value.id)
      else setError(failureMessage(exit))
    },
    [open, ownerJson, show],
  )

  const autoStarted = useRef(false)
  const handledRequest = useRef(newTerminalRequest)
  useEffect(() => {
    if (terminals === undefined || !canOpen) return
    if (newTerminalRequest > handledRequest.current) {
      handledRequest.current = newTerminalRequest
      autoStarted.current = true
      void openTerminal()
    } else if (terminals.length === 0 && !autoStarted.current) {
      autoStarted.current = true
      void openTerminal()
    }
  }, [terminals, canOpen, newTerminalRequest, openTerminal])

  useEffect(() => {
    commandsRef.current = {
      cycle: (step) => show(cycleTerminal(terminals ?? [], active, step)),
    }
    return () => {
      commandsRef.current = null
    }
  }, [commandsRef, show, terminals, active])

  const [confirming, setConfirming] = useState<ReadonlyArray<TerminalInfo>>()
  const askFirst = (targets: ReadonlyArray<TerminalInfo>) =>
    preferences.confirmClose && targets.some((terminal) => terminal.busy === true)

  const requestClose = (terminal: TerminalInfo) => {
    if (askFirst([terminal])) setConfirming([terminal])
    else void closeTerminal(terminal)
  }

  const requestCloseAll = () => {
    if (askFirst(terminals ?? [])) setConfirming(terminals ?? [])
    else void closeAll()
  }

  const closeTerminal = async (terminal: TerminalInfo) => {
    setError(undefined)
    const exit = await close({ payload: { terminalId: terminal.id } })
    setError(failureMessage(exit))
    if (terminals !== undefined && terminals.length <= 1) onHide()
  }

  const closeAll = async () => {
    setError(undefined)
    const exits = await Promise.all(
      (terminals ?? []).map((terminal) => close({ payload: { terminalId: terminal.id } })),
    )
    const failed = exits.map(failureMessage).find((message) => message !== undefined)
    if (failed !== undefined) setError(failed)
    else onHide()
  }

  const restartTerminal = async (terminal: TerminalInfo) => {
    setError(undefined)
    setError(failureMessage(await restart({ payload: { terminalId: terminal.id } })))
    views.current.get(terminal.id)?.focus()
  }

  const shownView = () => (active === undefined ? undefined : views.current.get(active))

  const sendSelection = (terminal: TerminalInfo) => {
    const text = views.current.get(terminal.id)?.selection() ?? ""
    if (text.trim() === "" || composerKey === undefined) return
    const title = terminalLabel(terminal)
    sendToComposer(composerKey, terminalSelectionMessage(text, title), terminalLabelOf(title, text))
  }

  const sendLastFailed = async (terminal: TerminalInfo) => {
    if (composerKey === undefined) return
    setError(undefined)
    const exit = await lastFailed({ payload: { terminalId: terminal.id } })
    if (Exit.isFailure(exit)) return setError(failureMessage(exit))
    if (exit.value === null) {
      setError(`No command has failed in ${terminalLabel(terminal)} since it started.`)
      return
    }
    const { command, output } = exit.value
    sendToComposer(
      composerKey,
      failedCommandMessage(exit.value),
      terminalLabelOf(command ?? "Failed command", output),
    )
  }

  const setSelectedOf = useCallback((terminalId: string, has: boolean) => {
    setSelected((current) => {
      if (current.has(terminalId) === has) return current
      const next = new Set(current)
      if (has) next.add(terminalId)
      else next.delete(terminalId)
      return next
    })
  }, [])
  const { after, onCloseAutoFocus } = useAfterClose()
  const find = () => setFinding(shownView())

  const onCommand = (command: TerminalCommand) => {
    if (command === "find") find()
  }

  const current = terminals?.find((terminal) => terminal.id === active)
  const tabStrip = useRef<HTMLDivElement>(null)
  useActiveInView(tabStrip, active, terminals?.length ?? 0)

  return (
    <section
      aria-label="Terminals"
      data-terminal-dock=""
      className="flex h-full min-h-0 min-w-0 flex-col"
    >
      <PaneHeader className="pl-1">
        <div
          ref={tabStrip}
          role="tablist"
          aria-label="Terminals"
          className="relative flex min-w-0 flex-1 scroll-fade-x items-center gap-0.5 overflow-x-auto scrollbar-none"
        >
          <Reorder order={(terminals ?? []).map(({ id }) => id).join(" ")} list={tabStrip}>
            {terminals?.map((terminal) => (
              <TerminalTab
                key={terminal.id}
                terminal={terminal}
                selected={terminal.id === active}
                renaming={renaming === terminal.id}
                onSelect={() => show(terminal.id)}
                onClose={() => requestClose(terminal)}
                onRenameStart={() => setRenaming(terminal.id)}
                onRename={(title) => {
                  setRenaming(undefined)
                  if (title !== undefined)
                    void rename({ payload: { terminalId: terminal.id, title } })
                  views.current.get(terminal.id)?.focus()
                }}
              />
            ))}
          </Reorder>
          <IconButton
            variant="ghost"
            size="icon-sm"
            label="New terminal"
            disabled={!canOpen}
            onClick={() => void openTerminal()}
            className="shrink-0 text-muted-foreground"
            tooltip={<>{`New terminal (${controlShortcut("Ctrl+Shift+`")})`}</>}
            side="top"
          >
            <Plus />
          </IconButton>
        </div>
        <DropdownMenu>
          <Hint label="More for the terminals">
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="More for the terminals"
                className="text-muted-foreground"
              >
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="end" className="w-60" onCloseAutoFocus={onCloseAutoFocus}>
            <DropdownMenuItem onSelect={() => after(() => onHistoryOpenChange(true))}>
              <History />
              Command history
            </DropdownMenuItem>
            <DropdownMenuItem disabled={current === undefined} onSelect={() => after(find)}>
              <Search />
              Find
              <DropdownMenuShortcut>{controlShortcut("Ctrl+F")}</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={current === undefined}
              onSelect={() => shownView()?.clear()}
            >
              <Eraser />
              Clear
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={current === undefined}
              onSelect={() => current !== undefined && void restartTerminal(current)}
            >
              <RotateCcw />
              Restart
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={!canOpen}>
                <Plus />
                New terminal with
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <ShellItems onOpen={(shell) => void openTerminal(shell)} />
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {onMove !== undefined && (
              <DropdownMenuItem onSelect={onMove}>
                {place === "right" ? <PanelBottom /> : <PanelRight />}
                {place === "right" ? "Move to the bottom" : "Move to the right"}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onHide}>
              <Minus />
              Hide the terminals
              <DropdownMenuShortcut>{controlShortcut("Ctrl+`")}</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={terminals === undefined || terminals.length === 0}
              onSelect={requestCloseAll}
            >
              <X />
              Close all terminals
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </PaneHeader>
      <PaneWell>
        {error !== undefined && (
          <p
            role="alert"
            className="shrink-0 border-b bg-destructive/10 px-3 py-1.5 text-2sm text-destructive"
          >
            {error}
          </p>
        )}
        <div className="relative min-h-0 flex-1">
          {terminals?.map((terminal) => (
            <TerminalView
              key={terminal.id}
              ref={(handle) => {
                if (handle === null) views.current.delete(terminal.id)
                else views.current.set(terminal.id, handle)
              }}
              info={terminal}
              active={terminal.id === active}
              preferences={preferences}
              onCommand={onCommand}
              onContextMenu={(at) =>
                setMenu({ ...at, terminal, view: views.current.get(terminal.id) })
              }
              onSelectionChange={(has) => setSelectedOf(terminal.id, has)}
              files={files}
            />
          ))}
          {terminals !== undefined && terminals.length === 0 && (
            <div className="flex h-full items-center justify-center text-2sm text-muted-foreground">
              {unavailable ?? "Opening a terminal…"}
            </div>
          )}
          {finding?.search !== undefined && (
            <TerminalFind
              search={finding.search}
              onClose={() => {
                setFinding(undefined)
                finding.focus()
              }}
            />
          )}
          <CommandHistoryDialog
            owner={owner}
            open={historyOpen}
            onOpenChange={onHistoryOpenChange}
            pickLabel={current?.state === "running" ? "Paste in the terminal" : "Copy"}
            onPick={(command) => {
              const view = current?.state === "running" ? shownView() : undefined
              if (view === undefined) {
                void copyToClipboard(command)
                return
              }
              view.paste(command)
              view.focus()
            }}
          />
          <CloseRunningDialog
            terminals={confirming}
            onCancel={() => setConfirming(undefined)}
            onConfirm={() => {
              const targets = confirming ?? []
              setConfirming(undefined)
              const [only] = targets
              if (targets.length === 1 && only !== undefined) void closeTerminal(only)
              else void closeAll()
            }}
          />
          {menu !== undefined && (
            <TerminalMenu
              at={menu}
              onClose={() => setMenu(undefined)}
              view={menu.view}
              onFind={() => setFinding(menu.view)}
              onRename={() => setRenaming(menu.terminal.id)}
              onRestart={() => void restartTerminal(menu.terminal)}
              onCloseTerminal={() => requestClose(menu.terminal)}
              onSendSelection={
                hasComposer && selected.has(menu.terminal.id)
                  ? () => sendSelection(menu.terminal)
                  : undefined
              }
              onSendFailed={
                hasComposer && menu.terminal.integration
                  ? () => void sendLastFailed(menu.terminal)
                  : undefined
              }
            />
          )}
        </div>
      </PaneWell>
      {current !== undefined && (
        <DockFooter
          key={current.id}
          terminal={current}
          canSend={hasComposer}
          selected={selected.has(current.id)}
          onSendSelection={() => sendSelection(current)}
          onSendFailed={() => void sendLastFailed(current)}
          onRestart={() => void restartTerminal(current)}
          onClose={() => void closeTerminal(current)}
        />
      )}
    </section>
  )
}

function DockFooter({
  terminal,
  canSend,
  selected,
  onSendSelection,
  onSendFailed,
  onRestart,
  onClose,
}: {
  readonly terminal: TerminalInfo
  readonly canSend: boolean
  readonly selected: boolean
  readonly onSendSelection: () => void
  readonly onSendFailed: () => void
  readonly onRestart: () => void
  readonly onClose: () => void
}) {
  const owner = usePaneOwner()
  const failed = hasFailed(terminal)
  const command = useFailedCommand(terminal, failed)
  const page = pageOf(terminal)
  const exited = terminal.state === "exited"
  const note = exited ? (
    terminal.exitCode === null ? (
      "The process ended"
    ) : (
      `The process exited with code ${terminal.exitCode}`
    )
  ) : terminal.busy === true ? (
    <RunningFor since={terminal.busySince} />
  ) : failed ? (
    `${command ?? "The last command"} failed`
  ) : (
    "Ready"
  )
  return (
    <PaneFooter>
      <span
        role="status"
        title={typeof note === "string" ? note : undefined}
        className={cn(
          "min-w-0 flex-1 truncate text-xs",
          failed ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {selected && canSend ? "Text picked" : note}
      </span>
      {selected && canSend ? (
        <Button size="sm" onClick={onSendSelection}>
          Add to my message
        </Button>
      ) : exited ? (
        <>
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button size="sm" onClick={onRestart}>
            Restart
          </Button>
        </>
      ) : page !== undefined ? (
        <Hint label={page}>
          <Button
            size="sm"
            onClick={() => {
              if (!requestPreview(owner, page, { explicit: true }))
                window.open(page, "_blank", "noopener,noreferrer")
            }}
          >
            Open the page
          </Button>
        </Hint>
      ) : (
        failed &&
        canSend && (
          <Hint label="Adds the log to your message">
            <Button size="sm" onClick={onSendFailed}>
              Ask the agent to fix it
            </Button>
          </Hint>
        )
      )}
    </PaneFooter>
  )
}

function RunningFor({ since }: { readonly since: string | null }) {
  const now = useNow(1_000)
  const ms = since === null ? 0 : now - Date.parse(since)
  return ms < 1_000 ? "Running" : `Running for ${formatElapsed(ms)}`
}

const useFailedCommand = (terminal: TerminalInfo, failed: boolean): string | undefined => {
  const lastFailed = useAtomSet(lastFailedCommandAtom, { mode: "promiseExit" })
  const [command, setCommand] = useState<string>()
  const terminalId = terminal.id
  useEffect(() => {
    if (!failed) return
    let current = true
    void lastFailed({ payload: { terminalId } }).then((exit) => {
      if (current) setCommand(Exit.isSuccess(exit) ? exit.value?.command?.trim() : undefined)
    })
    return () => {
      current = false
      setCommand(undefined)
    }
  }, [failed, lastFailed, terminalId])
  return command === "" ? undefined : command
}

function TerminalTab({
  terminal,
  selected,
  renaming,
  onSelect,
  onClose,
  onRenameStart,
  onRename,
}: {
  readonly terminal: TerminalInfo
  readonly selected: boolean
  readonly renaming: boolean
  readonly onSelect: () => void
  readonly onClose: () => void
  readonly onRenameStart: () => void
  readonly onRename: (title: string | undefined) => void
}) {
  const label = terminalLabel(terminal)
  const details = [
    terminal.shellName,
    terminal.cwd,
    terminal.opener === "agent" ? "opened by the agent" : undefined,
    terminal.location === "checkout" ? "still in the project's checkout" : undefined,
    terminal.lastExitCode !== null && terminal.lastExitCode !== 0
      ? `the last command exited with ${terminal.lastExitCode}`
      : undefined,
  ].filter((detail) => detail !== undefined)

  return (
    <div
      data-motion-key={terminal.id}
      className={cn(
        "group flex h-7 max-w-52 shrink-0 items-center gap-1.5 rounded-[10px] pr-0.5 pl-2 text-xs",
        selected ? "bg-selected text-foreground" : "text-muted-foreground hover:bg-foreground/8",
      )}
    >
      {renaming ? (
        <input
          autoFocus
          aria-label="Terminal name"
          defaultValue={terminal.title ?? ""}
          placeholder={label}
          className="h-6 w-32 rounded-sm border bg-background px-1 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
          onKeyDown={(event) => {
            if (event.key === "Enter") onRename(event.currentTarget.value)
            if (event.key === "Escape") onRename(undefined)
          }}
          onBlur={(event) => onRename(event.currentTarget.value)}
        />
      ) : (
        <Hint label={details.join(" · ")}>
          <button
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={onSelect}
            onDoubleClick={onRenameStart}
            className="flex min-w-0 items-center gap-1.5 outline-none focus-visible:underline"
          >
            <StateDot terminal={terminal} />
            <span className="truncate">{label}</span>
            {terminal.opener === "agent" && (
              <Bot className="size-3 shrink-0" aria-label="Opened by the agent" />
            )}
            {terminal.location === "checkout" && (
              <span className="shrink-0 rounded-sm bg-warning/15 px-1 text-xs text-warning">
                checkout
              </span>
            )}
            {terminal.state === "exited" && (
              <span className="shrink-0 text-xs text-muted-foreground">exited</span>
            )}
          </button>
        </Hint>
      )}
      <Hint label="Close">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Close ${label}`}
          onClick={onClose}
          className={cn(
            "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
            selected && "opacity-100",
          )}
        >
          <X className="size-3" />
        </Button>
      </Hint>
    </div>
  )
}

function StateDot({ terminal }: { readonly terminal: TerminalInfo }) {
  const state =
    terminal.busy === true
      ? { label: "Running a command", color: "bg-success" }
      : hasFailed(terminal)
        ? { label: "The last command failed", color: "bg-destructive" }
        : { label: "Ready", color: "bg-muted-foreground/40" }
  return (
    <span
      role="img"
      aria-label={state.label}
      className={cn(
        "size-1.5 shrink-0 rounded-full transition-colors duration-200",
        state.color,
        terminal.busy === true && "motion-safe:animate-pulse",
      )}
    />
  )
}

function ShellItems({ onOpen }: { readonly onOpen: (shell: string | null) => void }) {
  const result = useAtomValue(shellsAtom)
  if (!AsyncResult.isSuccess(result)) {
    return (
      <DropdownMenuLabel className="text-muted-foreground">Looking for shells…</DropdownMenuLabel>
    )
  }
  if (result.value.length === 0) {
    return (
      <DropdownMenuLabel className="text-muted-foreground">No shell was found.</DropdownMenuLabel>
    )
  }
  return (
    <>
      {result.value.map((shell) => (
        <DropdownMenuItem key={shell.id} title={shell.path} onSelect={() => onOpen(shell.id)}>
          <ShellIcon shell={shell.id} className="size-4" />
          {shell.name}
        </DropdownMenuItem>
      ))}
    </>
  )
}

function TerminalMenu({
  at,
  view,
  onClose,
  onFind,
  onRename,
  onRestart,
  onCloseTerminal,
  onSendSelection,
  onSendFailed,
}: {
  readonly at: { readonly x: number; readonly y: number }
  readonly onSendSelection: (() => void) | undefined
  readonly onSendFailed: (() => void) | undefined
  readonly view: TerminalViewHandle | undefined
  readonly onClose: () => void
  readonly onFind: () => void
  readonly onRename: () => void
  readonly onRestart: () => void
  readonly onCloseTerminal: () => void
}) {
  return (
    <DropdownMenu open onOpenChange={(open) => !open && onClose()}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden="true" className="fixed size-0" style={{ left: at.x, top: at.y }} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" onCloseAutoFocus={() => view?.focus()}>
        <DropdownMenuItem onSelect={() => void view?.copySelection()}>Copy</DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() =>
            void navigator.clipboard.readText().then(
              (text) => view?.paste(text),
              () => undefined,
            )
          }
        >
          Paste
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => view?.selectAll()}>Select all</DropdownMenuItem>
        {(onSendSelection !== undefined || onSendFailed !== undefined) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={onSendSelection === undefined} onSelect={onSendSelection}>
              <MessageSquareQuote />
              Send selection to chat
            </DropdownMenuItem>
            <DropdownMenuItem disabled={onSendFailed === undefined} onSelect={onSendFailed}>
              <MessageSquareWarning />
              Send last failed command to chat
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onFind}>Find…</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => view?.clear()}>Clear</DropdownMenuItem>
        <DropdownMenuItem onSelect={onRename}>Rename…</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onRestart}>Restart</DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onSelect={onCloseTerminal}>
          Close
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function CloseRunningDialog({
  terminals,
  onCancel,
  onConfirm,
}: {
  readonly terminals: ReadonlyArray<TerminalInfo> | undefined
  readonly onCancel: () => void
  readonly onConfirm: () => void
}) {
  const running = (terminals ?? []).filter((terminal) => terminal.busy === true)
  const many = (terminals?.length ?? 0) > 1
  const [first] = running
  return (
    <AlertDialog
      open={terminals !== undefined}
      onOpenChange={(open) => {
        if (!open) onCancel()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {many
              ? "Close every terminal?"
              : `Close ${first === undefined ? "this terminal" : terminalLabel(first)}?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {running.length === 1
              ? "A command is still running in it. Closing stops it."
              : `Commands are still running in ${running.length} terminals. Closing stops them.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={onConfirm}>
            {many ? "Close all" : "Close"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
