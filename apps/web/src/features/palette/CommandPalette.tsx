import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { isNoProject, type Project, type Session } from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { Command } from "cmdk"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Check, ChevronLeft, ChevronRight, Filter } from "lucide-react"
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { CommandItem, CommandList } from "@/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Pills } from "@/components/Pills"
import { Kbd } from "@/components/ui/kbd"
import { Spinner } from "@/components/ui/spinner"
import { ScrollArea } from "@/components/ui/scroll-area"
import { openAddRepository } from "@/features/projects/addRepository"
import { threadProjectsAtom } from "@/features/projects/atoms"
import { ProjectIcon } from "@/features/projects/ProjectIcon"
import {
  allSessionsAtom,
  endSessionAtom,
  setArchivedAtom,
  setPinnedAtom,
} from "@/features/session/atoms"
import {
  openSetting,
  openSettings,
  SECTION_INFO,
  SETTINGS_SECTIONS,
} from "@/features/settings/settings"
import { SETTINGS_INDEX } from "@/features/settings/settingsIndex"
import { ThreadStatus } from "@/features/session/ThreadStatus"
import { useAllTelemetry } from "@/features/telemetry/atoms"
import { roomForTwo, useOpenBeside } from "@/features/panes/openBeside"
import { useShownThreads } from "@/features/panes/shownThreads"
import { insideTerminal, isMac, shortcutCaps, shortcutLabel } from "@/lib/shortcuts"
import { openUsage } from "@/features/usage/usage"
import { openDecisions } from "@/features/decisions/decisions"
import { COLOR_THEMES } from "@/lib/colorThemes"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { useColorTheme, useThemeChoice } from "@/lib/theme"
import { copyToClipboard } from "@/lib/clipboard"
import { useHiddenSections } from "@/features/workflow/useWorkflow"
import {
  applySuggestion,
  asksForEnded,
  filterSuggestions,
  hasFilters,
  parseFilters,
  type ThreadFilters,
  threadMatches,
} from "./filters.ts"
import { PaletteNote } from "./PaletteNote.tsx"
import { rankMatches } from "./rank.ts"
import {
  flattenPages,
  frecency,
  groupCommands,
  orderGroups,
  isPaletteShortcut,
  PALETTE_SCOPES,
  type PaletteCommand,
  type PaletteMode,
  type PaletteOutcome,
  type PalettePage,
  rankedByUse,
  readThreadVisits,
  readUsage,
  splitPaletteInput,
  storeUsage,
  type Usage,
  usePaletteSources,
  useRegisteredCommands,
  withUseNow,
} from "./registry.ts"
import { CommandIcon, hasIcon } from "./commandIcon.tsx"
import { needsYou, threadsNeedingYou } from "@/features/attention/nextThread"

const THREAD_LIMIT = 40
const RESULT_LIMIT = 60
const START_THREADS = 6
const START_FEWEST = 3
const START_ACTIONS = 3
const STARTERS = ["thread.new", "approvals.inbox", "theme.scheme"]

export interface MessageSearch {
  readonly Results: (props: {
    readonly query: string
    readonly filters?: ThreadFilters | undefined
    readonly onPick: () => void
  }) => ReactNode
}

interface Thread {
  readonly session: Session
  readonly project: Project
}

const copy = (text: string) => void copyToClipboard(text)

const caretAtEnd = (target: EventTarget): boolean =>
  !(target instanceof HTMLInputElement) ||
  (target.selectionStart === target.value.length && target.selectionEnd === target.value.length)

export function CommandPalette({ messages }: { readonly messages?: MessageSearch | undefined }) {
  const [open, setOpen] = useState(false)
  const [openedAt, setOpenedAt] = useState(0)
  const [visits, setVisits] = useState<Usage>({})
  const [search, setSearch] = useState("")
  const [scope, setScope] = useState<PaletteMode>("all")
  const [pages, setPages] = useState<ReadonlyArray<PalettePage>>([])
  const [returns, setReturns] = useState<ReadonlyArray<string>>([])
  const [usage, setUsage] = useState(readUsage)
  const [highlighted, setHighlighted] = useState("")
  const [pending, setPending] = useState<string>()
  const [error, setError] = useState<string>()
  const navigate = useNavigate()
  const [scheme, chooseScheme] = useThemeChoice()
  const [colorTheme, chooseColorTheme] = useColorTheme()
  const registered = useRegisteredCommands()
  const sources = usePaletteSources()
  const sessions = useAtomValue(allSessionsAtom)
  const telemetry = useAllTelemetry()
  const projects = useAtomValue(threadProjectsAtom)
  const end = useAtomSet(endSessionAtom, { mode: "promiseExit" })
  const pin = useAtomSet(setPinnedAtom, { mode: "promiseExit" })
  const archive = useAtomSet(setArchivedAtom, { mode: "promiseExit" })
  const openRef = useRef(open)
  useEffect(() => {
    openRef.current = open
  }, [open])

  const page = pages.at(-1)
  const listArea = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const viewport = listArea.current?.querySelector<HTMLElement>(
      "[data-slot=scroll-area-viewport]",
    )
    if (viewport !== null && viewport !== undefined) viewport.scrollTop = 0
  }, [search, pages, scope])
  useEffect(() => {
    inputRef.current?.focus()
    const first = listArea.current?.querySelector("[cmdk-item]")
    setHighlighted(first?.getAttribute("data-value") ?? "")
  }, [pages, scope])
  const parsed = parseFilters(search)
  const freeText = page === undefined ? parsed.text.trim() : search.trim()
  const mode = page === undefined ? scope : "actions"

  const type = (next: string) => {
    setError(undefined)
    const typed = splitPaletteInput(next)
    if (page !== undefined || scope !== "all" || typed.mode === "all") {
      setSearch(next)
      return
    }
    setScope(typed.mode)
    setSearch(typed.body)
  }

  const look = (next: PaletteMode) => {
    if (page !== undefined) setSearch(returns[0] ?? "")
    setPages([])
    setReturns([])
    setError(undefined)
    setScope(next)
  }

  const show = useCallback(() => {
    setOpenedAt(Date.now())
    setVisits(readThreadVisits())
    setOpen(true)
  }, [])

  const close = useCallback(() => {
    setOpen(false)
    setSearch("")
    setScope("all")
    setPages([])
    setReturns([])
    setPending(undefined)
    setError(undefined)
  }, [])

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!isPaletteShortcut(event, isMac()) || insideTerminal(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      if (openRef.current) close()
      else show()
    }
    window.addEventListener("keydown", onKeyDown, true)
    return () => window.removeEventListener("keydown", onKeyDown, true)
  }, [close, show])

  const goTo = useCallback(
    (session: Session) => {
      close()
      void navigate({
        to: "/projects/$projectId/sessions/$sessionId",
        params: { projectId: session.projectId, sessionId: session.id },
      })
    },
    [close, navigate],
  )

  const openBeside = useOpenBeside()
  const shownThreads = useShownThreads()
  const opensBeside = (session: Session) =>
    shownThreads.length > 0 && !shownThreads.includes(session.id) && roomForTwo()

  const hidden = useHiddenSections()
  const builtIn = useMemo(
    (): ReadonlyArray<PaletteCommand> => [
      {
        id: "thread.new",
        title: "New thread",
        group: "General",
        shortcut: shortcutLabel("thread.new"),
        keywords: ["chat", "start"],
        run: () => void navigate({ to: "/" }),
      },
      {
        id: "usage.open",
        title: "Usage: tokens and cost",
        group: "General",
        keywords: ["tokens", "cost", "dashboard", "limits", "spend"],
        run: openUsage,
      },
      {
        id: "decisions.open",
        title: "Decisions: what ran and who allowed it",
        group: "General",
        keywords: ["audit", "log", "permissions", "allowed", "denied", "history", "export"],
        run: () => openDecisions(),
      },
      {
        id: "project.add",
        title: "Add a repository",
        group: "General",
        keywords: ["project", "clone", "open"],
        run: openAddRepository,
      },
      {
        id: "theme.scheme",
        title: "Color scheme",
        group: "General",
        detail: scheme === "system" ? "Match the system" : scheme === "dark" ? "Dark" : "Light",
        keywords: ["theme", "appearance", "mode", "dark", "light"],
        page: {
          title: "Color scheme",
          items: (["light", "dark", "system"] as const).map((choice): PaletteCommand => ({
            id: `theme.${choice}`,
            title: choice === "system" ? "Match the system" : choice === "dark" ? "Dark" : "Light",
            group: "Color scheme",
            checked: scheme === choice,
            run: () => chooseScheme(choice),
          })),
        },
      },
      {
        id: "theme.color",
        title: "Color theme",
        group: "General",
        detail: COLOR_THEMES.find((theme) => theme.id === colorTheme)?.label,
        keywords: ["theme", "colors", "palette", "accent", "appearance"],
        page: {
          title: "Color theme",
          items: COLOR_THEMES.map((theme): PaletteCommand => ({
            id: `theme.color.${theme.id}`,
            title: theme.label,
            group: "Color theme",
            detail: theme.description,
            checked: theme.id === colorTheme,
            run: () => chooseColorTheme(theme.id),
          })),
        },
      },
      ...SETTINGS_SECTIONS.filter(
        (section) => section !== "usage" && section !== "decisions" && !hidden.has(section),
      ).map((section): PaletteCommand => ({
        id: `settings.${section}`,
        title: `Settings: ${SECTION_INFO[section].label}`,
        group: "Settings",
        keywords: [...SECTION_INFO[section].keywords],
        run: () => openSettings(section),
      })),
    ],
    [chooseColorTheme, chooseScheme, colorTheme, hidden, navigate, scheme],
  )

  const settingCommands = useMemo(
    (): ReadonlyArray<PaletteCommand> =>
      SETTINGS_INDEX.filter((entry) => !hidden.has(entry.section)).map((entry) => ({
        id: `setting.${entry.section}.${entry.label}`,
        title: entry.label,
        group: "Settings",
        detail: SECTION_INFO[entry.section].label,
        keywords: [SECTION_INFO[entry.section].label, "settings", ...(entry.keywords ?? [])],
        run: () => openSetting(entry.section, entry.label, entry.item),
      })),
    [hidden],
  )

  const commands = useMemo(() => [...builtIn, ...registered], [registered, builtIn])
  const threads = useMemo(
    () =>
      AsyncResult.isSuccess(sessions) && AsyncResult.isSuccess(projects)
        ? threadList(sessions.value, projects.value)
        : [],
    [projects, sessions],
  )

  const runCommand = async (command: PaletteCommand) => {
    if (pending !== undefined) return
    if (command.page !== undefined) {
      pushPage(command.page)
      return
    }
    const next = withUseNow(usage, command.id)
    setUsage(next)
    storeUsage(next)
    const result = command.run()
    if (!(result instanceof Promise)) {
      close()
      return
    }
    setError(undefined)
    setPending(command.title)
    const outcome: PaletteOutcome = await result
    setPending(undefined)
    if (outcome === undefined) close()
    else setError(outcome.error)
  }

  const pushPage = (next: PalettePage) => {
    setPages((current) => [...current, next])
    setReturns((current) => [...current, search])
    setSearch("")
    setError(undefined)
  }

  const popPage = () => {
    setPages((current) => current.slice(0, -1))
    setReturns((current) => current.slice(0, -1))
    setSearch(returns.at(-1) ?? "")
    setError(undefined)
  }

  const threadActions = (thread: Thread): PalettePage => {
    const { session, project } = thread
    const endWith = (removeWorktree: boolean) => async (): Promise<PaletteOutcome> => {
      const exit = await end({
        payload: { sessionId: session.id, removeWorktree },
        reactivityKeys: [keys.sessions(session.projectId)],
      })
      return Exit.isSuccess(exit) ? undefined : { error: describeCause(exit.cause) }
    }
    const onEnd = project.settings.worktreeOnEnd
    const endItems: ReadonlyArray<PaletteCommand> =
      session.inWorktree && onEnd === "ask"
        ? [
            {
              id: "thread-action.end.keep",
              title: "End it and keep the worktree",
              group: "End",
              detail: `The branch ${session.branch} is kept.`,
              run: endWith(false),
            },
            {
              id: "thread-action.end.remove",
              title: "End it and delete the worktree",
              group: "End",
              detail: "Uncommitted changes in it are lost. The branch is kept.",
              run: endWith(true),
            },
          ]
        : [
            {
              id: "thread-action.end.confirm",
              title: "End it",
              group: "End",
              detail: isNoProject(session.projectId)
                ? "The agent stops. The files it made are kept."
                : !session.inWorktree
                  ? "The agent stops. Your checkout is left as it is."
                  : onEnd === "remove"
                    ? "Its worktree is deleted, as the project's settings ask. The branch is kept."
                    : "Its worktree and branch are kept, as the project's settings ask.",
              run: endWith(session.inWorktree && onEnd === "remove"),
            },
          ]
    const link = `${window.location.origin}/projects/${session.projectId}/sessions/${session.id}`
    return {
      title: session.title,
      placeholder: "Search this thread's actions…",
      items: [
        {
          id: "thread-action.open",
          title: "Open",
          group: "Thread",
          run: () => goTo(session),
        },
        ...(opensBeside(session)
          ? [
              {
                id: "thread-action.beside",
                title: "Open beside",
                group: "Thread",
                keywords: ["split", "side by side", "two"],
                shortcut: shortcutCaps("Alt+Enter", isMac()).join(isMac() ? "" : "+"),
                run: () => openBeside(session),
              } satisfies PaletteCommand,
            ]
          : []),
        {
          id: "thread-action.copy-link",
          title: "Copy its link",
          group: "Thread",
          detail: link,
          run: () => copy(link),
        },
        ...(session.branch === ""
          ? []
          : [
              {
                id: "thread-action.copy-branch",
                title: "Copy the branch name",
                group: "Thread",
                detail: session.branch,
                run: () => copy(session.branch),
              } satisfies PaletteCommand,
            ]),
        ...(session.status === "ended"
          ? []
          : ([
              {
                id: "thread-action.pin",
                title: session.pinnedAt != null ? "Unpin it" : "Pin it",
                group: "Thread",
                keywords: ["pin", "top", "favorite"],
                run: async (): Promise<PaletteOutcome> => {
                  const exit = await pin({
                    payload: { sessionId: session.id, pinned: session.pinnedAt == null },
                  })
                  return Exit.isSuccess(exit) ? undefined : { error: describeCause(exit.cause) }
                },
              },
              {
                id: "thread-action.archive",
                title: session.archivedAt != null ? "Unarchive it" : "Archive it",
                group: "Thread",
                keywords: ["archive", "hide"],
                detail:
                  session.archivedAt != null
                    ? undefined
                    : "Hidden until it needs you. It keeps running.",
                run: async (): Promise<PaletteOutcome> => {
                  const exit = await archive({
                    payload: { sessionId: session.id, archived: session.archivedAt == null },
                  })
                  return Exit.isSuccess(exit) ? undefined : { error: describeCause(exit.cause) }
                },
              },
            ] satisfies ReadonlyArray<PaletteCommand>)),
        ...(session.status === "ended"
          ? []
          : [
              {
                id: "thread-action.end",
                title: "End the thread",
                group: "Thread",
                keywords: ["stop", "archive", "close"],
                page: {
                  title: `End “${session.title}”?`,
                  placeholder: "What happens to its worktree?",
                  items: endItems,
                },
              } satisfies PaletteCommand,
            ]),
      ],
    }
  }

  const highlightedThread =
    page === undefined && highlighted.startsWith("thread:")
      ? threads.find(({ session }) => `thread:${session.id}` === highlighted)
      : undefined
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (pending !== undefined) {
      if (event.key !== "Escape") event.preventDefault()
      return
    }
    if (event.key === "Backspace" && search === "" && (pages.length > 0 || scope !== "all")) {
      event.preventDefault()
      if (pages.length > 0) popPage()
      else setScope("all")
      return
    }
    if (highlightedThread === undefined) return
    if (event.key === "Enter" && event.altKey) {
      event.preventDefault()
      close()
      openBeside(highlightedThread.session)
      return
    }
    const wantsActions =
      (event.key === "ArrowRight" && caretAtEnd(event.target)) ||
      (event.key === "Enter" && (event.ctrlKey || event.metaKey))
    if (!wantsActions) return
    event.preventDefault()
    pushPage(threadActions(highlightedThread))
  }

  const filtersOn = hasFilters(parsed.filters)
  const textual = freeText !== ""
  const showActions = mode === "actions" || (mode === "all" && !filtersOn)
  const showThreads = mode === "all" || mode === "threads"
  const suggestions =
    page === undefined && (mode === "threads" || mode === "messages")
      ? filterSuggestions(
          parsed.last,
          threads.map(({ project }) => project.name).filter(unique),
          threads
            .map(({ session }) => session.branch)
            .filter((branch, at, all) => branch !== "" && unique(branch, at, all)),
        )
      : []
  const typingFilter = parsed.last?.key !== undefined

  const matching = threads.filter(({ session, project }) =>
    threadMatches(session, project.name, parsed.filters),
  )
  const orderedThreads = ((): ReadonlyArray<Thread> => {
    if (textual || filtersOn) {
      const shown = asksForEnded(parsed.filters) || textual
      return matching
        .filter(({ session }) => shown || session.status !== "ended")
        .toSorted(
          (a, b) => Number(a.session.status === "ended") - Number(b.session.status === "ended"),
        )
    }
    const live = matching.filter(({ session }) => session.status !== "ended")
    const queue = threadsNeedingYou(
      live.map(({ session }) => session),
      telemetry,
    ).map(({ id }) => id)
    const rest = live.filter(
      ({ session }) => !needsYou(session, telemetry) && session.status !== "running",
    )
    return [
      ...live
        .filter(({ session }) => needsYou(session, telemetry))
        .toSorted((a, b) => queue.indexOf(a.session.id) - queue.indexOf(b.session.id)),
      ...live.filter(({ session }) => session.status === "running"),
      ...rankedByUse(rest, ({ session }) => session.id, visits, openedAt).slice(0, THREAD_LIMIT),
    ]
  })()

  const startCommands = (): ReadonlyArray<PaletteCommand> =>
    rankedByUse(
      commands.toSorted((a, b) => starterRank(a.id) - starterRank(b.id)),
      (command) => command.id,
      usage,
      openedAt,
    ).slice(0, START_ACTIONS)

  const results = ((): ReadonlyArray<Result> => {
    const asThread = (thread: Thread): Result => ({ thread })
    const asCommand = (command: PaletteCommand): Result => ({ command })
    if (textual) {
      return rankMatches(
        [
          ...(showThreads ? orderedThreads.map(asThread) : []),
          ...(showActions
            ? [...commands, ...flattenPages(commands), ...settingCommands].map(asCommand)
            : []),
        ],
        (result) => {
          if (result.thread === undefined) {
            const { command } = result
            return {
              title: command.title,
              keywords: [command.group, command.detail ?? "", ...(command.keywords ?? [])],
              use: frecency(usage[command.id], openedAt),
            }
          }
          const { session, project } = result.thread
          return {
            title: session.title,
            keywords: [project.name, session.branch, session.provider],
            use: session.status === "ended" ? -1 : frecency(visits[session.id], openedAt),
          }
        },
        freeText,
      ).slice(0, RESULT_LIMIT)
    }
    if (mode === "threads" || (mode === "all" && filtersOn)) return orderedThreads.map(asThread)
    if (mode === "actions") {
      return orderGroups(groupCommands(commands)).flatMap(([, items]) => items.map(asCommand))
    }
    const waiting = orderedThreads.filter(({ session }) => needsYou(session, telemetry)).length
    return [
      ...orderedThreads
        .slice(0, Math.min(START_THREADS, Math.max(START_FEWEST, waiting)))
        .map(asThread),
      ...startCommands().map(asCommand),
    ]
  })()

  const suggestionItems =
    parsed.last !== undefined &&
    suggestions.map((suggestion) => (
      <CommandItem
        key={suggestion.label}
        value={`filter:${suggestion.label}`}
        check={false}
        onSelect={() => {
          if (parsed.last === undefined) return
          setSearch(applySuggestion(search, parsed.last, suggestion.insert))
          inputRef.current?.focus()
        }}
      >
        <Filter className="text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono text-xs">{suggestion.label}</span>
        <Meta>{suggestion.detail}</Meta>
        <Kind>Filter</Kind>
      </CommandItem>
    ))

  const rootContent = () => {
    if (mode === "messages") {
      return messages === undefined ? null : (
        <>
          {typingFilter && suggestionItems}
          <messages.Results query={freeText} filters={parsed.filters} onPick={close} />
          {!typingFilter && suggestionItems}
        </>
      )
    }
    if (mode === "files" || mode === "skills") {
      const source = sources.get(mode)
      return source === undefined ? (
        <PaletteNote>
          {mode === "files"
            ? "Open a thread to find its files."
            : "Open a thread that takes messages to add a skill to it."}
        </PaletteNote>
      ) : (
        <source.Results query={freeText} close={close} />
      )
    }
    return (
      <>
        {typingFilter && suggestionItems}
        {results.map((result) =>
          result.thread !== undefined ? (
            <ThreadItem
              key={result.thread.session.id}
              thread={result.thread}
              onSelect={() => goTo(result.thread.session)}
              onActions={() => pushPage(threadActions(result.thread))}
            />
          ) : (
            <PaletteItem
              key={`${result.command.id}:${result.command.title}`}
              command={result.command}
              kind={
                result.command.group === "Settings"
                  ? "Setting"
                  : mode === "actions"
                    ? result.command.group
                    : "Action"
              }
              onRun={runCommand}
            />
          ),
        )}
        {!typingFilter && suggestionItems}
        {results.length === 0 && suggestions.length === 0 && (
          <PaletteNote>Nothing matches.</PaletteNote>
        )}
      </>
    )
  }

  const pageContent = (current: PalettePage) => {
    if (current.Results !== undefined) {
      return <current.Results query={freeText} close={close} />
    }
    const all = current.items ?? []
    const grouped = groupCommands(all).length > 1
    const icons = all.some(hasIcon)
    const items = rankMatches(
      all,
      (command) => ({
        title: command.title,
        keywords: [command.group, command.detail ?? "", ...(command.keywords ?? [])],
      }),
      freeText,
    )
    return items.length === 0 ? (
      <PaletteNote>Nothing matches.</PaletteNote>
    ) : (
      items.map((command) => (
        <PaletteItem
          key={command.id}
          command={command}
          kind={grouped ? command.group : undefined}
          icon={icons}
          onRun={runCommand}
        />
      ))
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? show() : close())}>
      <DialogContent
        showCloseButton={false}
        className="top-[12svh] block translate-y-0 overflow-visible border-0 bg-transparent p-0 sm:max-w-160"
        onEscapeKeyDown={(event) => {
          if (pages.length === 0) return
          event.preventDefault()
          popPage()
        }}
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <DialogDescription className="sr-only">
          Run a command, go to a thread, or search messages
        </DialogDescription>
        <Command
          value={highlighted}
          onValueChange={setHighlighted}
          onKeyDown={onKeyDown}
          shouldFilter={false}
          className="tray flex flex-col border p-1 text-sm shadow-xl smooth-25"
        >
          <div className="well flex min-h-15 items-center gap-2.5 px-3.5 smooth-20">
            {page !== undefined && (
              <button
                type="button"
                aria-label={`Back from ${page.title}`}
                onClick={popPage}
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.stopPropagation()
                }}
                className="flex h-7 max-w-[45%] shrink-0 items-center gap-1 rounded-full bg-foreground/8 pr-3 pl-1.5 text-2sm transition-colors outline-none hover:bg-foreground/12 focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <ChevronLeft className="size-3.5 shrink-0" />
                <span className="truncate">{page.title}</span>
              </button>
            )}
            <Command.Input
              ref={inputRef}
              value={search}
              onValueChange={type}
              disabled={pending !== undefined}
              placeholder={
                page === undefined
                  ? SCOPE_PLACEHOLDER[scope]
                  : (page.placeholder ?? `Search ${page.title}…`)
              }
              className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground disabled:opacity-50"
            />
          </div>
          <ScrollArea orientation="horizontal" viewportClassName="px-1.25 pt-1.5 pb-0.5">
            <Pills
              label="Search in"
              options={SCOPES}
              value={page === undefined ? scope : undefined}
              onChange={look}
            />
          </ScrollArea>
          <div ref={listArea} className="[&_[cmdk-group-heading]]:hidden">
            <CommandList well={false} className="max-h-[min(25rem,52svh)] px-1.25">
              {page === undefined ? rootContent() : pageContent(page)}
            </CommandList>
          </div>
          <Outcome pending={pending} error={error} />
        </Command>
      </DialogContent>
    </Dialog>
  )
}

type Result =
  | { readonly thread: Thread; readonly command?: undefined }
  | { readonly command: PaletteCommand; readonly thread?: undefined }

const SCOPES = PALETTE_SCOPES.map(({ mode, label, prefix }) => ({
  value: mode,
  label,
  hint: prefix,
}))

const starterRank = (id: string): number => {
  const at = STARTERS.indexOf(id)
  return at === -1 ? STARTERS.length : at
}

const SCOPE_PLACEHOLDER: Record<PaletteMode, string> = {
  all: "Search threads and actions",
  actions: "Search actions",
  threads: "Search threads, or filter with is: project: provider: branch:",
  messages: "Search the messages of every thread",
  files: "Search this thread's files",
  skills: "Search skills",
}

const unique = <T,>(value: T, index: number, all: ReadonlyArray<T>) => all.indexOf(value) === index

function Meta({ children }: { readonly children: ReactNode }) {
  return (
    <span
      title={typeof children === "string" ? children : undefined}
      className="min-w-0 shrink-[99] truncate text-right text-xs text-muted-foreground"
    >
      {children}
    </span>
  )
}

function Kind({ children }: { readonly children: ReactNode }) {
  return (
    <span className="min-w-12 shrink-0 text-right text-xs text-muted-foreground">{children}</span>
  )
}

function ThreadItem({
  thread,
  onSelect,
  onActions,
}: {
  readonly thread: Thread
  readonly onSelect: () => void
  readonly onActions: () => void
}) {
  const { session, project } = thread
  return (
    <CommandItem value={`thread:${session.id}`} check={false} onSelect={onSelect}>
      <ProjectIcon project={project} className="size-4" />
      <span className="min-w-0 flex-1 truncate" title={`${session.title}, in ${project.name}`}>
        {session.title}
      </span>
      <span
        title={session.branch}
        className="max-w-[35%] min-w-0 truncate font-mono text-xs text-muted-foreground max-sm:hidden"
      >
        {session.branch}
      </span>
      <span className="shrink-0 text-xs text-muted-foreground">
        <ThreadStatus status={session.status} />
      </span>
      <span className="group-data-[selected=true]/command-item:hidden">
        <Kind>Thread</Kind>
      </span>
      <button
        type="button"
        tabIndex={-1}
        title="More actions (→)"
        aria-label={`More actions for ${session.title}`}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.stopPropagation()
          onActions()
        }}
        className="-mr-1 hidden h-6 items-center gap-1 rounded-full pr-1 pl-2 text-xs text-muted-foreground group-data-[selected=true]/command-item:flex hover:bg-foreground/8 hover:text-foreground"
      >
        More
        <ChevronRight className="size-3.5" />
      </button>
    </CommandItem>
  )
}

function PaletteItem({
  command,
  kind,
  icon = true,
  onRun,
}: {
  readonly command: PaletteCommand
  readonly icon?: boolean
  readonly kind: string | undefined
  readonly onRun: (command: PaletteCommand) => Promise<void>
}) {
  return (
    <CommandItem
      value={`cmd:${command.id}`}
      onSelect={() => void onRun(command)}
      check={false}
      aria-current={command.checked === true ? "true" : undefined}
    >
      {icon && <CommandIcon command={command} />}
      <span className="mr-auto min-w-0 truncate sm:max-w-[70%] sm:shrink-0">{command.title}</span>
      {command.detail !== undefined && <Meta>{command.detail}</Meta>}
      {command.shortcut !== undefined && <Kbd>{command.shortcut}</Kbd>}
      {command.checked === true && <Check />}
      {kind !== undefined && <Kind>{kind}</Kind>}
      {command.page !== undefined && <ChevronRight className="size-3.5 text-muted-foreground" />}
    </CommandItem>
  )
}

function Outcome({
  pending,
  error,
}: {
  readonly pending: string | undefined
  readonly error: string | undefined
}) {
  if (pending !== undefined) {
    return (
      <p
        role="status"
        className="flex items-center gap-2 px-3.75 py-2 text-xs text-muted-foreground"
      >
        <Spinner className="size-3.5" /> {pending}…
      </p>
    )
  }
  if (error === undefined) return null
  return (
    <p role="alert" className="px-3.75 py-2 text-xs wrap-anywhere text-destructive">
      {error}
    </p>
  )
}

const threadList = (
  sessions: ReadonlyArray<Session>,
  projects: ReadonlyArray<Project>,
): ReadonlyArray<Thread> => {
  const byId = new Map(projects.map((project) => [project.id, project] as const))
  return sessions
    .flatMap((session) => {
      const project = byId.get(session.projectId)
      return project === undefined ? [] : [{ session, project }]
    })
    .toSorted((a, b) => Date.parse(b.session.updatedAt) - Date.parse(a.session.updatedAt))
}
