import { usePreviewAgent } from "@/features/browser/agentBridge"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  acceptsMessages,
  type ChatMessage,
  checkSuitesOf,
  effectiveSettingsOf,
  isBudgetPause,
  isNoProject,
  mayChangeFiles,
  parseQuestions,
  type Project,
  QUESTION_TOOL,
  type SessionId,
  type TerminalOwner,
  type TurnChanges,
} from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { browserPreferencesAtom } from "@/features/browser/atoms"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useBrowser } from "@/features/browser/useBrowser"
import type { InsertBlock } from "@/features/chat/blocks"
import { Composer, type ComposerHandle } from "@/features/chat/Composer"
import { MessageList } from "@/features/chat/MessageList"
import { ChatThreadProvider } from "@/features/chat/RichLinks"
import { WorkspaceFrame } from "@/features/layout/WorkspaceFrame"
import { PlanPanel } from "@/features/plans/PlanPanel"
import { plansIn, shownPlan, waitingPlan } from "@/features/plans/plans"
import { QuestionPanel } from "@/features/questions/QuestionPanel"
import { DockedRequests } from "@/features/review/DockedRequests"
import { TeamDock } from "@/features/team/TeamDock"
import { ToolPanel, ToolRail } from "./panel/SessionPanel.tsx"
import { GUEST_TOOLS, toolsOf } from "./panel/shelf.ts"
import { StoppedNote } from "./StoppedNote.tsx"
import { latestWorkTurn } from "./checkHistory.ts"
import { TurnResult } from "./TurnResult.tsx"
import { turnCheck } from "./turnResult.ts"
import { useChecksState, useLatestRun } from "./checks.ts"
import {
  approvalsByToolUse,
  pendingChanges,
  pendingConfirmations,
  type SessionView,
  stoppedByRestart,
} from "./state.ts"
import { activityOfThread } from "./activity.ts"
import { ContextInspector } from "./ContextInspector.tsx"
import { ThreadHeader } from "./ThreadHeader.tsx"
import { ThreadNow } from "./ThreadNow.tsx"
import { ThreadRows } from "./ThreadRows.tsx"
import { showTurnChanges } from "./panel/diffScope.ts"
import { RewindCard } from "./RewindCard.tsx"
import { useFork } from "./useFork.ts"
import { budgetAtom, interruptAtom, startFreshAtom, undoRewindAtom } from "./atoms.ts"
import { useSetupWorktree } from "./panel/useSetupWorktree.ts"
import { CompareCard, RunFiles } from "@/features/compare/CompareCard"
import { flippedTo, showCompare } from "@/features/compare/compare"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { TranscriptSearch } from "@/features/chat/TranscriptSearch"
import type { TranscriptFind } from "@/features/chat/transcriptIndex"
import { filesActionFor, requestFilesAction } from "@/features/files/openRequest"
import { useIsActivePane } from "@/lib/activePane"
import { insideTerminal, isMac, modPressed, modShortcut } from "@/lib/shortcuts"
import { useThreadPalette } from "./useThreadPalette.tsx"
import type { TranscriptActions } from "@/features/chat/transcriptActions"
import { promptHistory } from "@/features/chat/composerKeys"
import { useTranscript } from "./useTranscript.ts"
import { failureMessage } from "@/lib/errors"
import { openDecisions } from "@/features/decisions/decisions"
import { registerComposer } from "@/features/chat/composerBus"
import { useTerminalFiles } from "@/features/terminal/useTerminalFiles"

export interface WorkspaceSearch {
  readonly file?: string | undefined
  readonly message?: string | undefined
}

const SEARCH_TOP_INSET = 110

const useWithoutBudgetPause = (
  sessionId: SessionId,
  messages: ReadonlyArray<ChatMessage>,
  focus: string | undefined,
): ReadonlyArray<ChatMessage> => {
  const budget = useAtomValue(budgetAtom(sessionId))
  const shownInDock = AsyncResult.isSuccess(budget) && budget.value !== null
  return useMemo(
    () =>
      shownInDock
        ? messages.filter((message) => message.id === focus || !isBudgetPause(message.content))
        : messages,
    [focus, messages, shownInDock],
  )
}

export function Workspace({
  project,
  view,
  search,
}: {
  readonly project: Project
  readonly view: SessionView
  readonly search: WorkspaceSearch
}) {
  const { session, approvals } = view
  const active = useIsActivePane()
  usePreviewAgent(session.id)
  const groupId = session.groupId ?? undefined
  const [startAtTop] = useState(() => flippedTo(session.id) !== undefined)
  const changes = useMemo(() => pendingChanges(approvals), [approvals])
  const confirmations = useMemo(() => pendingConfirmations(approvals), [approvals])
  const byToolUse = useMemo(() => approvalsByToolUse(approvals), [approvals])
  const transcript = useTranscript(view)
  const history = useMemo(() => promptHistory(view.messages), [view.messages])
  const waiting = changes.length + confirmations.length
  const asked = confirmations.find((confirmation) => confirmation.toolName === QUESTION_TOOL)
  const questions = asked === undefined ? undefined : parseQuestions(asked.input)
  const proposed = useMemo(() => waitingPlan(approvals), [approvals])
  const cards = confirmations.filter(
    (each) => each.id !== proposed?.confirmation.id && (questions === undefined || each !== asked),
  )
  const docked = cards.length > 0 || changes.length > 0
  const rows = (
    <ThreadRows session={session} project={project} queued={view.queued} usage={view.usage} />
  )

  const { messages: held, todos, tasks, toolCalls } = view
  const doing = useMemo(
    () => activityOfThread({ session, messages: held, todos, tasks, toolCalls, approvals }),
    [session, held, todos, tasks, toolCalls, approvals],
  )
  const activity = useMemo(
    () =>
      Object.values(toolCalls).filter(
        (call) => call.status !== "running" && mayChangeFiles(call.toolName),
      ).length,
    [toolCalls],
  )
  const composer = useRef<ComposerHandle>(null)
  const canReference =
    acceptsMessages(session) && questions === undefined && proposed === undefined && !docked
  const terminalOwner = useMemo(
    (): TerminalOwner => ({ _tag: "Session", sessionId: session.id }),
    [session.id],
  )
  const terminalFiles = useTerminalFiles(session)
  const terminals = useMemo(
    () => ({
      owner: terminalOwner,
      unavailable: session.status === "ended" ? "This thread has ended." : undefined,
      files: terminalFiles,
    }),
    [terminalOwner, session.status, terminalFiles],
  )
  useEffect(() => {
    if (!canReference) return
    return registerComposer(session.id, {
      block: (text, label) => composer.current?.insert({ kind: "block", text, label }),
      attach: (files) => composer.current?.attach(files),
      dropAttachment: (id) => composer.current?.dropAttachment(id),
    })
  }, [canReference, session.id])

  const browser = useBrowser(
    session.id,
    view.toolCalls,
    view.messages,
    session.status === "running" || session.status === "waiting_for_human",
  )
  const browserPreferences = useAtomValue(browserPreferencesAtom)
  const offerLocalAddresses = AsyncResult.isSuccess(browserPreferences)
    ? browserPreferences.value.offerLocalAddresses
    : true

  const insertBlock = useCallback<InsertBlock>(
    (text, label) => composer.current?.insert({ kind: "block", text, label }),
    [],
  )
  const [rewinding, setRewinding] = useState<ChatMessage>()
  const fork = useFork(session)
  const [forkError, setForkError] = useState<string>()
  const working = session.status === "running" || session.status === "waiting_for_human"
  const showTurn = useCallback(
    (changes: TurnChanges) => showTurnChanges(session.id, changes.messageId),
    [session.id],
  )
  const [searching, setSearching] = useState(false)
  const searchInput = useRef<HTMLInputElement>(null)
  const [find, setFind] = useState<TranscriptFind>()
  const focus = find?.hits[find.current]?.messageId ?? search.message
  const messages = useWithoutBudgetPause(session.id, transcript.messages, focus)
  const checksState = useChecksState(session.id)
  const latestRun = useLatestRun(session.id)
  const outcome = useMemo(() => {
    if (working || view.error !== null || isNoProject(session.projectId)) return undefined
    const suites = checkSuitesOf(effectiveSettingsOf(project))
    const calls = transcript.toolCalls
    const turn = latestWorkTurn(messages, calls, view.turnChanges, suites)
    if (turn === undefined) return undefined
    const changes = view.turnChanges[turn.id]
    const check = turnCheck({
      turn,
      messages,
      calls,
      suites,
      state: checksState,
      latest: latestRun,
    })
    return changes === undefined && check === undefined ? undefined : { turn, changes, check }
  }, [
    working,
    view.error,
    view.turnChanges,
    session.projectId,
    project,
    transcript.toolCalls,
    messages,
    checksState,
    latestRun,
  ])
  const summedUp = outcome?.check?.messageId
  const shownMessages = useMemo(
    () =>
      summedUp === undefined || summedUp === focus
        ? messages
        : messages.filter((message) => message.id !== summedUp),
    [messages, summedUp, focus],
  )
  const planAbove = useMemo(
    () =>
      proposed !== undefined && shownPlan(plansIn(messages), proposed.confirmation) !== undefined,
    [messages, proposed],
  )

  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!modPressed(event, isMac()) || insideTerminal(event.target)) return
      const files = filesActionFor(event, isMac())
      if (files !== undefined) {
        event.preventDefault()
        requestFilesAction(session.id, files)
        return
      }
      if (event.key.toLowerCase() !== "f" || event.shiftKey || event.altKey) return
      if (event.target instanceof Element && event.target.closest(".cm-editor") !== null) return
      event.preventDefault()
      setSearching(true)
      searchInput.current?.focus()
      searchInput.current?.select()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [active, session.id])
  const undoRewind = useAtomSet(undoRewindAtom, { mode: "promiseExit" })
  const transcriptActions = useMemo(
    (): TranscriptActions | undefined =>
      acceptsMessages(session) && session.status !== "ended"
        ? {
            onRewind: (message) =>
              setRewinding((current) => (current?.id === message.id ? undefined : message)),
            onFork: fork,
            working,
            onUndoRewind: async (messageId) => {
              const exit = await undoRewind({ payload: { sessionId: session.id, messageId } })
              return failureMessage(exit)
            },
          }
        : undefined,
    [fork, session, undoRewind, working],
  )
  const setupWorktree = useSetupWorktree(session)
  const runSetupWorktree = useRef(setupWorktree.run)
  useEffect(() => {
    runSetupWorktree.current = setupWorktree.run
  })
  const canSetupWorktree = setupWorktree.available
  const interrupt = useAtomSet(interruptAtom, { mode: "promiseExit" })
  const startFresh = useAtomSet(startFreshAtom, { mode: "promiseExit" })
  const paletteCommands = useMemo((): ReadonlyArray<PaletteCommand> => {
    const searchThread: PaletteCommand = {
      id: "thread.search",
      title: "Search this thread",
      group: "This thread",
      shortcut: modShortcut("F"),
      detail: "Find in this thread",
      keywords: ["find", "transcript", "outline", "turns"],
      run: () => setSearching(true),
    }
    const decisions: PaletteCommand = {
      id: "thread.decisions",
      title: "Decisions in this thread",
      group: "This thread",
      detail: "What ran, and who allowed it",
      keywords: ["audit", "log", "permissions", "allowed", "denied", "history"],
      run: () => openDecisions({ sessionId: session.id }),
    }
    const compare: ReadonlyArray<PaletteCommand> =
      session.groupId == null
        ? [searchThread, decisions]
        : [
            searchThread,
            decisions,
            {
              id: "thread.compare",
              title: "Compare runs",
              group: "This thread",
              keywords: ["models", "group", "keep"],
              run: () => showCompare(session.groupId ?? "", session.id),
            },
          ]
    if (session.status === "ended") return compare
    return [
      ...compare,
      ...(working
        ? []
        : [
            {
              id: "thread.fork",
              title: "Fork this thread",
              group: "This thread",
              detail: isNoProject(session.projectId)
                ? "Into a thread and a folder of its own"
                : "Into a thread and a worktree of its own",
              keywords: ["branch", "copy", "duplicate"],
              run: () => {
                setForkError(undefined)
                void fork().then(setForkError)
              },
            },
          ]),
      ...(canSetupWorktree && !working
        ? [
            {
              id: "thread.worktree",
              title: "Set up a worktree",
              group: "This thread",
              keywords: ["isolate", "branch"],
              run: () => void runSetupWorktree.current(),
            },
          ]
        : []),
      ...(!working && session.sdkSessionId !== null
        ? [
            {
              id: "thread.fresh",
              title: "Start a fresh session",
              group: "This thread",
              detail: "Free up the agent's context",
              keywords: ["context", "compact", "clear", "reset", "tokens"],
              run: () => void startFresh({ payload: { sessionId: session.id } }),
            },
          ]
        : []),
      ...(working
        ? [
            {
              id: "thread.stop",
              title: "Stop the agent",
              group: "This thread",
              keywords: ["interrupt", "cancel"],
              run: () => void interrupt({ payload: { sessionId: session.id } }),
            },
          ]
        : []),
    ]
  }, [canSetupWorktree, fork, interrupt, session, startFresh, working])
  usePaletteCommands("thread", paletteCommands)
  useThreadPalette(session, composer)
  const asking =
    (asked !== undefined && questions !== undefined) || proposed !== undefined || docked
  const [dock, setDock] = useState<HTMLDivElement | null>(null)
  const [dockHeight, setDockHeight] = useState(0)
  const attachDock = useCallback((node: HTMLDivElement | null) => {
    setDock(node)
    if (node !== null) setDockHeight(node.offsetHeight)
  }, [])
  useEffect(() => {
    if (dock === null) return
    const observer = new ResizeObserver(() => setDockHeight(dock.offsetHeight))
    observer.observe(dock)
    return () => observer.disconnect()
  }, [dock])

  useEffect(() => {
    if (!active) return
    const previous = document.title
    document.title =
      waiting > 0
        ? `(${waiting}) Waiting for you · ${session.title}`
        : `${session.title} · Humanity`
    return () => {
      document.title = previous
    }
  }, [active, waiting, session.title])

  return (
    <WorkspaceFrame
      terminals={terminals}
      header={(actions) => <ThreadHeader project={project} session={session} actions={actions} />}
      tools={toolsOf(session.projectId)}
      guests={GUEST_TOOLS}
      rail={(shelf, onSelect, onSplit) => (
        <ToolRail
          session={session}
          shelf={shelf}
          guests={GUEST_TOOLS}
          browserUnseen={browser.unseen && offerLocalAddresses}
          onSelect={onSelect}
          onSplit={onSplit}
        />
      )}
      panel={({ tool, split, visible, onClose }) => (
        <ToolPanel
          key={session.id}
          session={session}
          activity={activity}
          turns={view.turnChanges}
          agentComments={view.agentComments}
          tool={tool}
          split={split}
          visible={visible}
          onClose={onClose}
          browser={browser}
          onCapture={
            canReference
              ? {
                  block: (text, label) => composer.current?.insert({ kind: "block", text, label }),
                  attach: (files) => composer.current?.attach(files),
                }
              : undefined
          }
          onReference={
            canReference
              ? (reference) => composer.current?.insert({ kind: "reference", reference })
              : undefined
          }
        />
      )}
    >
      <ContextInspector
        session={session}
        messages={transcript.messages}
        usage={view.usage}
        hasEarlier={transcript.hasEarlier}
      />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1">
          {forkError !== undefined && (
            <p
              role="alert"
              className="absolute inset-x-0 top-14 z-10 px-4 text-center text-2sm text-destructive"
            >
              {forkError}
            </p>
          )}
          {searching && (
            <div className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center">
              <TranscriptSearch
                input={searchInput}
                sessionId={session.id}
                messages={transcript.messages}
                toolCalls={transcript.toolCalls}
                hasEarlier={transcript.hasEarlier}
                onFocus={setFind}
                onClose={() => {
                  setSearching(false)
                  setFind(undefined)
                }}
              />
            </div>
          )}
          <ChatThreadProvider session={session}>
            <MessageList
              focus={focus}
              find={find}
              startAtTop={startAtTop}
              rewind={
                rewinding === undefined
                  ? undefined
                  : {
                      messageId: rewinding.id,
                      card: (
                        <RewindCard
                          key={rewinding.id}
                          session={session}
                          message={rewinding}
                          bottomInset={dockHeight}
                          onClose={() => setRewinding(undefined)}
                          onRewound={(text) => composer.current?.replace(text)}
                        />
                      ),
                    }
              }
              underPrompt={
                groupId === undefined ? undefined : (
                  <CompareCard session={session} groupId={groupId} project={project} />
                )
              }
              onFocusMissing={
                transcript.hasEarlier && !transcript.loading
                  ? () => void transcript.loadEarlier()
                  : undefined
              }
              actions={transcriptActions}
              turnChanges={view.turnChanges}
              onShowTurnChanges={showTurn}
              bottomInset={dockHeight}
              topInset={searching ? SEARCH_TOP_INSET : undefined}
              messages={shownMessages}
              toolCalls={transcript.toolCalls}
              liveSessionId={session.id}
              working={session.status === "running"}
              approvals={byToolUse}
              worktreePath={session.worktreePath}
              empty={
                <p className="py-12 text-center text-2sm text-muted-foreground">No messages yet.</p>
              }
              earlier={
                transcript.hasEarlier ? (
                  <div className="flex flex-col items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={transcript.loading}
                      onClick={() => void transcript.loadEarlier()}
                    >
                      {transcript.loading && <Spinner />}
                      Show earlier messages
                    </Button>
                    {transcript.error !== undefined && (
                      <p className="text-2sm text-destructive">{transcript.error}</p>
                    )}
                  </div>
                ) : undefined
              }
              footer={
                <>
                  <div className="empty:hidden">
                    {view.error !== null ? (
                      <StoppedNote
                        error={view.error}
                        plan={view.usage.plan}
                        onSwitch={
                          acceptsMessages(session)
                            ? () => composer.current?.openModelPicker()
                            : undefined
                        }
                      />
                    ) : (
                      <>
                        {outcome !== undefined && (
                          <TurnResult
                            key={outcome.turn.id}
                            session={session}
                            changes={outcome.changes}
                            check={outcome.check}
                            onInsert={canReference ? insertBlock : undefined}
                          />
                        )}
                        {groupId !== undefined && <RunFiles session={session} groupId={groupId} />}
                      </>
                    )}
                  </div>
                  <ThreadNow
                    session={session}
                    goal={view.goal}
                    stoppedByRestart={stoppedByRestart(view)}
                    activity={doing}
                    toolCalls={view.toolCalls}
                    queued={view.queued}
                    checksShown={outcome?.check !== undefined}
                    onInsert={canReference ? insertBlock : undefined}
                    onSwitchModel={
                      canReference ? () => composer.current?.openModelPicker() : undefined
                    }
                    onDone={() => composer.current?.focus()}
                  />
                </>
              }
            />
          </ChatThreadProvider>
        </div>
        <div
          ref={attachDock}
          className="pointer-events-none absolute inset-x-0 bottom-0 flex max-h-[calc(100%-3.5rem)] flex-col"
        >
          {!asking && (
            <div
              aria-hidden
              className="absolute inset-x-0 bottom-0 h-26 bg-linear-to-t from-background from-[1.25rem] to-transparent"
            />
          )}
          <div className="group/dock flex max-h-[calc(100svh-3.5rem)] shrink-0">
            <div className="relative min-w-0 flex-1 scrollbar-thin scrollbar-gutter-stable overflow-y-auto has-[[data-slot=file-mention-menu]]:overflow-visible has-[[data-slot=skill-menu]]:overflow-visible has-[[data-slot=slash-menu]]:overflow-visible">
              <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-4 *:pointer-events-auto">
                <TeamDock session={session} answers={!asking} />
                {asking ? (
                  <div className="@container/composer flex animate-in flex-col duration-150 ease-out slide-in-from-bottom-2 [&_[data-slot=tray]>*]:animate-in [&_[data-slot=tray]>*]:duration-150 [&_[data-slot=tray]>*]:fade-in-0">
                    {asked !== undefined && questions !== undefined ? (
                      <QuestionPanel
                        key={asked.id}
                        confirmation={asked}
                        questions={questions}
                        shelf={rows}
                      />
                    ) : proposed !== undefined ? (
                      <PlanPanel
                        key={proposed.confirmation.id}
                        confirmation={proposed.confirmation}
                        plan={proposed.plan}
                        session={session}
                        readsAbove={planAbove}
                        shelf={rows}
                      />
                    ) : (
                      <DockedRequests
                        confirmations={cards}
                        changes={changes}
                        project={project}
                        worktreePath={session.worktreePath}
                        file={search.file}
                        shelf={rows}
                      />
                    )}
                  </div>
                ) : (
                  <Composer
                    ref={composer}
                    session={session}
                    project={project}
                    usage={view.usage}
                    queued={view.queued}
                    capabilities={view.capabilities}
                    stopped={view.error}
                    suggestion={view.suggestion}
                    commands={view.commands}
                    history={history}
                  />
                )}
              </div>
            </div>
            {/* A menu lifts the clipping, and the scrollbar's gutter with it. This keeps its room. */}
            <div
              aria-hidden
              className="-ml-px hidden shrink-0 overflow-hidden scrollbar-thin scrollbar-gutter-stable group-has-[[data-slot=file-mention-menu]]/dock:block group-has-[[data-slot=skill-menu]]/dock:block group-has-[[data-slot=slash-menu]]/dock:block"
            >
              <div className="w-px" />
            </div>
          </div>
        </div>
      </div>
    </WorkspaceFrame>
  )
}
