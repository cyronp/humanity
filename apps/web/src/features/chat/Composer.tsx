import { useAtomSet } from "@effect/atom-react"
import {
  acceptsMessages,
  type AgentCapabilities,
  type AgentCommand,
  type Autonomy,
  DEFAULT_ACCOUNT,
  type DeliveryStatus,
  onlyInAuto,
  type Project,
  PROVIDER_NAMES,
  PROVIDER_STEERS,
  type QueuedMessage,
  quotaExhausted,
  type ReasoningEffort,
  type Session,
  type SessionUsage,
} from "@humanity/contracts"
import { Exit } from "effect"
import { ArrowUp, Clock, CornerDownLeft, RotateCcw, Square, TriangleAlert, X } from "lucide-react"
import {
  type FormEvent,
  memo,
  type Ref,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react"
import { Hint } from "@/components/Hint"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import type { PromptInsertion } from "@/features/extensions/prompt"
import { useSkills } from "@/features/extensions/useServers"
import { AutonomyPicker } from "@/features/policy/AutonomyPicker"
import { ModelPicker } from "@/features/providers/ModelPicker"
import { agentName } from "@/features/providers/ProviderIcon"
import { type ModelChoice, staysWithAgent } from "@/features/providers/models"
import {
  sideChatAtom,
  goalAtom,
  interruptAtom,
  searchSessionFilesAtom,
  searchSymbolsAtom,
  sendMessageAtom,
  setAutonomyAtom,
  setEffortAtom,
  setModelAtom,
  switchProviderAtom,
} from "@/features/session/atoms"
import { isBusy } from "@/features/session/state"
import { useSuggestsPrompts } from "@/features/settings/composerPreferences"
import { ThreadRows } from "@/features/session/ThreadRows"
import { formatWhen, sendTimeAfter } from "@/features/session/usage"
import { UsageRing } from "@/features/session/UsageRing"
import { useUsageLimit } from "@/features/session/useUsageLimit"
import { useConnectionLost } from "@/lib/connectionNotice"
import { describeCause } from "@/lib/errors"
import { isMac, modKey } from "@/lib/shortcuts"
import { useUiPreferences } from "@/lib/uiPreferences"
import { useAction } from "@/lib/useAction"
import { SaveTemplateRow, TemplateModelRow } from "@/features/library/TemplateRows"
import { openSettings } from "@/features/settings/settings"
import { useTemplateCommands } from "@/features/library/useTemplates"
import { VoiceBars } from "@/features/voice/VoiceBars"
import { VoiceButton } from "@/features/voice/VoiceButton"
import { useTool, useToolOffer } from "@/features/workflow/useWorkflow"
import { AddMenu } from "./AddMenu.tsx"
import { BRIEF_MS, BriefNote } from "./BriefNote.tsx"
import { KeyHint, SendButton, SendMenu, type SendWay, StopButton } from "./ChatBox.tsx"
import { useOpenBeside } from "@/features/panes/openBeside"
import { readComposerDraft, swapDraft } from "@/features/session/drafts"
import { ShelfError, ShelfRow } from "./ComposerShelf.tsx"
import { GOAL_OPTIONS, GoalSetupRow } from "./Goal.tsx"
import { agentSlashCommands } from "./slashCommands.ts"
import { sentMessage } from "./sentMessage.ts"
import { PromptBox, usePromptDraft } from "./PromptBox.tsx"

export interface ComposerHandle {
  readonly focus: () => void
  readonly insert: (insertion: PromptInsertion) => void
  readonly dropAttachment: (id: string) => void
  readonly attach: (files: ReadonlyArray<File>) => void
  readonly openModelPicker: () => void
  readonly replace: (text: string) => void
  readonly changeAutonomy: (autonomy: Autonomy) => void
  readonly changeModel: (choice: ModelChoice) => void
  readonly changeEffort: (effort: ReasoningEffort | null) => void
}

type Way = "usual" | "steer" | "stop" | "now"

const deliveryLabel: Record<Exclude<DeliveryStatus, "uncertain">, string> = {
  submitted: "Sent to the provider. Receipt unconfirmed.",
  accepted: "Accepted for this turn.",
  providerQueued: "Queued by the agent.",
  queued: "Could not join this turn. Queued for the next one.",
  budget: "Waiting for a higher budget.",
  scheduled: "Scheduled.",
  sent: "Sent.",
}

const ALT_ENTER = [isMac() ? "⌥" : "Alt", "Enter"]

export const Composer = memo(function Composer({
  session,
  project,
  usage,
  queued,
  capabilities,
  stopped,
  suggestion,
  commands,
  history,
  ref,
}: {
  readonly session: Session
  readonly project: Project
  readonly usage: SessionUsage
  readonly capabilities?: AgentCapabilities | undefined
  readonly queued: ReadonlyArray<QueuedMessage>
  readonly stopped: string | null
  readonly suggestion: string | null
  readonly commands: ReadonlyArray<AgentCommand>
  readonly history?: ReadonlyArray<string> | undefined
  readonly ref?: Ref<ComposerHandle>
}) {
  const { id: sessionId, projectId, autonomy, provider, model, effort } = session
  const accountId = session.accountId ?? DEFAULT_ACCOUNT
  const disabled = !acceptsMessages(session)
  const busy = isBusy(session.status)
  const lost = useConnectionLost()
  const limit = useUsageLimit(stopped, usage.plan)
  const sendAt =
    busy || limit === undefined || limit.resetsAt === null
      ? undefined
      : sendTimeAfter(limit.resetsAt)
  const [{ sendKey }] = useUiPreferences()

  const { run: send, error, pending, setError } = useAction(sendMessageAtom)
  const side = useAction(sideChatAtom)
  const goals = useAction(goalAtom)
  const openBeside = useOpenBeside()
  const [goalOptions, setGoalOptions] = useState(GOAL_OPTIONS)
  const [notice, setNotice] = useState<{ readonly text: string }>()
  const [uncertain, setUncertain] = useState(false)
  useEffect(() => {
    if (notice === undefined) return
    const timer = setTimeout(() => setNotice(undefined), BRIEF_MS)
    return () => clearTimeout(timer)
  }, [notice])
  const retry = useRef<{ id: string; body: string } | undefined>(undefined)
  const autonomyChange = useAction(setAutonomyAtom)
  const updateModel = useAtomSet(setModelAtom, { mode: "promiseExit" })
  const moveThread = useAtomSet(switchProviderAtom, { mode: "promiseExit" })
  const effortChange = useAction(setEffortAtom)
  const stopping = useAction(interruptAtom)
  const [modelError, setModelError] = useState<string>()
  const [lastWay, setLastWay] = useState<Way>("usual")
  const searchFiles = useAtomSet(searchSessionFilesAtom, { mode: "promiseExit" })
  const searchSymbols = useAtomSet(searchSymbolsAtom, { mode: "promiseExit" })
  const skills = useSkills(session.projectId)
  const agent = agentName(session.provider, session.model)
  const agentCommands = useMemo(
    () => agentSlashCommands(commands, agent, skills),
    [commands, agent, skills],
  )
  const draft = usePromptDraft({
    search: (query, recent) => searchFiles({ payload: { sessionId, query, recent } }),
    searchSymbols: (query) => searchSymbols({ payload: { sessionId, query } }),
    recentScope: projectId,
    disabled,
    persistKey: sessionId,
    projectId,
    inThread: true,
    agentCommands,
    onCommandAction: (action) => {
      switch (action.type) {
        case "autonomy":
          void changeAutonomy(action.autonomy)
          return
        case "model":
          setPickerOpen(true)
          return
        case "stash":
          stash()
          return
        case "create-preset":
          openSettings("presets")
          return
      }
    },
  })
  const { text, setText, message, files, textarea, insert, voice } = draft
  const [pickerOpen, setPickerOpen] = useState(false)
  const pickerQueue = useRef<Promise<void>>(Promise.resolve())
  const inOrder = (task: () => Promise<void>) => {
    pickerQueue.current = pickerQueue.current.then(task)
    return pickerQueue.current
  }
  const focus = () => {
    const box = textarea.current
    const active = document.activeElement
    const mine = active === null || active === document.body || box?.form?.contains(active) === true
    if (mine && !window.matchMedia("(pointer: coarse)").matches) box?.focus()
  }
  useImperativeHandle(ref, () => ({
    focus,
    insert,
    dropAttachment: files.remove,
    attach: (added) => void files.add(added),
    openModelPicker: () => setPickerOpen(true),
    replace: (next) => {
      setText(next)
      textarea.current?.focus()
    },
    changeAutonomy: (next) => void changeAutonomy(next),
    changeModel: (choice) => void changeModel(choice),
    changeEffort: (next) => void changeEffort(next),
  }))

  const library = useTool("library")
  const libraryOffer = useToolOffer("library")
  const dictation = useTool("dictation")
  useTemplateCommands(draft.templates, draft.applyTemplate)

  const empty = message === ""
  const suggests = useSuggestsPrompts()
  const suggested =
    suggests &&
    !disabled &&
    !busy &&
    !stopping.pending &&
    session.cliSince == null &&
    !draft.blocks.some((block) => block.kind === "citation")
      ? (suggestion ?? undefined)
      : undefined
  const command = /^\/(goal|side|btw)(?:\s|$)/.exec(text.trimStart())?.[1]
  const isGoal = command === "goal"
  const bareCommand = !voice.active && /^\/(goal|side|btw)\s*$/.test(text.trimStart())
  const blocked =
    disabled ||
    pending ||
    side.pending ||
    goals.pending ||
    lost ||
    files.reading ||
    empty ||
    bareCommand
  const stash = () => {
    if (files.reading || voice.active || pending) return
    const current = readComposerDraft(sessionId)
    const previous = swapDraft(sessionId, current)
    if (
      !previous.text &&
      !previous.attachments.length &&
      !previous.blocks.length &&
      !current.text &&
      !current.attachments.length &&
      !current.blocks.length
    ) {
      setNotice({ text: "No stored draft in this thread." })
      return
    }
    draft.restoreDraft(previous)
    setNotice({
      text:
        previous.text || previous.attachments.length || previous.blocks.length
          ? "Draft restored."
          : `Draft stored. ${modKey()}+S brings it back.`,
    })
  }

  const submit = async (way: Way = "usual") => {
    if (blocked || (!voice.active && draft.holdForBlanks())) return
    const said = await draft.heard()
    if (said === "") return
    setError(undefined)
    side.setError(undefined)
    goals.setError(undefined)
    setLastWay(way)
    setNotice(undefined)
    setUncertain(false)
    if (command) {
      const question = said.replace(/\/(goal|side|btw)\s*/, "").trim()
      if (files.items.length) {
        setError("Send attachments in the thread first.")
        return
      }
      if (isGoal) {
        const action =
          question === "pause" || question === "clear" || question === "resume"
            ? question
            : undefined
        if (!question) {
          setError("Describe your goal after /goal.")
          return
        }
        const result = await goals.run({
          payload: {
            sessionId,
            command: action
              ? { _tag: action }
              : { _tag: "start", spec: { objective: question, ...goalOptions } },
          },
        })
        if (Exit.isSuccess(result)) draft.sent()
      } else {
        if (!question) {
          setError("Write a question after /side.")
          return
        }
        const result = await side.run({ payload: { sessionId, question } })
        if (Exit.isSuccess(result)) {
          draft.sent()
          openBeside(result.value)
        }
      }
      return
    }
    const payload = {
      sessionId,
      text: said,
      ...draft.extras,
      ...(way === "steer" ? { steer: true } : {}),
      ...(way === "stop" ? { stopFirst: true } : {}),
      ...(way === "usual" && sendAt !== undefined ? { sendAt } : {}),
    }
    const body = JSON.stringify(payload)
    const commandId = retry.current?.body === body ? retry.current.id : crypto.randomUUID()
    retry.current = { id: commandId, body }
    const exit = await send({ payload: { ...payload, commandId } })
    if (Exit.isSuccess(exit)) {
      retry.current = undefined
      const status = exit.value
      if (status !== "uncertain") draft.sent()
      if (status === "uncertain") setUncertain(true)
      else if (way === "steer" && status !== "budget") setNotice({ text: deliveryLabel[status] })
      if (status === "sent" || status === "accepted") sentMessage.send(sessionId)
    }
    focus()
  }

  const stop = async () => {
    await stopping.run({ payload: { sessionId } })
    focus()
  }

  const changeAutonomy = async (next: Autonomy) => {
    await autonomyChange.run({ payload: { sessionId, autonomy: next } })
  }

  const changeModel = async (choice: ModelChoice) => {
    setModelError(undefined)
    const exit: Exit.Exit<unknown, unknown> = staysWithAgent({ provider, model, accountId }, choice)
      ? await updateModel({ payload: { sessionId, model: choice.model } })
      : await moveThread({
          payload: {
            sessionId,
            provider: choice.provider,
            model: choice.model,
            ...(choice.accountId === undefined ? {} : { accountId: choice.accountId }),
          },
        })
    if (Exit.isFailure(exit)) setModelError(describeCause(exit.cause))
  }

  const changeEffort = async (next: ReasoningEffort | null) => {
    await effortChange.run({ payload: { sessionId, effort: next } })
  }

  const usualKeys = sendKey === "enter" ? ["Enter"] : [modKey(), "Enter"]
  const steers =
    (capabilities ? capabilities.steering !== "none" : PROVIDER_STEERS[provider]) &&
    files.items.length === 0
  const ways: ReadonlyArray<SendWay> = command
    ? []
    : busy
      ? [
          {
            id: "queue",
            icon: Clock,
            label: "Queue",
            detail: "Goes when this turn ends.",
            keys: usualKeys,
            onSelect: () => void submit(),
          },
          {
            id: "steer",
            icon: CornerDownLeft,
            label: "Steer now",
            detail: steers
              ? capabilities?.steering === "inbox"
                ? "Passes the message to the provider."
                : "Tries to join the running turn."
              : files.items.length > 0
                ? "Files are sent when the turn ends."
                : `Not available in ${PROVIDER_NAMES[provider]}.`,
            keys: ALT_ENTER,
            disabled: !steers,
            onSelect: () => void submit("steer"),
          },
          {
            id: "stop",
            icon: Square,
            label: "Stop, then send",
            detail: "Drops what is left of this turn.",
            onSelect: () => void submit("stop"),
          },
        ]
      : sendAt === undefined
        ? []
        : [
            {
              id: "timed",
              icon: Clock,
              label: `Send at ${formatWhen(sendAt)}`,
              detail: "Waits for the limit to reset.",
              keys: usualKeys,
              onSelect: () => void submit(),
            },
            {
              id: "now",
              icon: ArrowUp,
              label: "Send now",
              detail: "Tries again at once.",
              keys: ALT_ENTER,
              onSelect: () => void submit("now"),
            },
          ]

  const sendButton = (
    <SendButton
      ready={!blocked}
      disabled={blocked}
      sending={pending || side.pending || goals.pending}
      timed={!command && sendAt !== undefined}
      label={
        command
          ? isGoal
            ? "Send goal command"
            : "Ask in side chat"
          : busy
            ? "Send when the agent finishes"
            : sendAt === undefined
              ? "Send"
              : `Send at ${formatWhen(sendAt)}`
      }
      {...(ways.length > 0 && !empty ? { className: "rounded-r-none" } : {})}
    />
  )

  return (
    <form
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
          event.preventDefault()
          event.stopPropagation()
          stash()
        }
      }}
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        void submit()
      }}
    >
      <PromptBox
        draft={draft}
        disabled={disabled}
        sending={pending}
        onSubmit={() => void submit()}
        history={history}
        onAltSend={
          busy && steers
            ? () => void submit("steer")
            : sendAt === undefined
              ? undefined
              : () => void submit("now")
        }
        onEscape={busy && !stopping.pending ? () => void stop() : undefined}
        suggestion={suggested}
        placeholder={
          disabled
            ? "This thread has ended."
            : stopping.pending
              ? "Stopping the agent…"
              : session.cliSince != null
                ? "Sending brings the thread back from the CLI."
                : busy
                  ? queued.length > 0
                    ? "Queue another message"
                    : "Queue a message for when it finishes"
                  : "Ask anything. / commands, $ skills, @ files."
        }
        shelf={
          <>
            {isGoal && !/^\/goal\s+(pause|clear|resume)\s*$/.test(text) && (
              <GoalSetupRow options={goalOptions} onChange={setGoalOptions} />
            )}
            {uncertain && (
              <ShelfRow
                urgency="blocked"
                tone="warning"
                icon={<TriangleAlert />}
                title="Not sure it was sent."
                detail="Check the conversation before sending it again."
              >
                <IconButton
                  type="button"
                  variant="muted"
                  size="icon-xs"
                  label="Dismiss"
                  onClick={() => setUncertain(false)}
                >
                  <X />
                </IconButton>
              </ShelfRow>
            )}
            <ThreadRows
              session={session}
              project={project}
              queued={queued}
              usage={usage}
              limit={limit}
              exhausted={limit !== undefined && quotaExhausted(stopped, usage.plan, new Date())}
              onSwitchModel={() => setPickerOpen(true)}
            />
            <TemplateModelRow
              draft={draft}
              current={{ provider, model }}
              onSwitch={(wanted) => void changeModel(wanted)}
            />
            {library && draft.saving && <SaveTemplateRow draft={draft} projectId={projectId} />}
            <ShelfError
              title="Not sent."
              message={error ?? side.error ?? goals.error}
              onDismiss={() => {
                side.setError(undefined)
                goals.setError(undefined)
                setError(undefined)
                focus()
              }}
            >
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={blocked}
                onClick={() => void submit(lastWay)}
              >
                <RotateCcw />
                Try again
              </Button>
            </ShelfError>
            <ShelfError
              title="The agent was not stopped."
              message={stopping.error}
              onDismiss={() => stopping.setError(undefined)}
            />
            <ShelfError
              title="The permissions were not changed."
              message={autonomyChange.error}
              onDismiss={() => autonomyChange.setError(undefined)}
            />
            <ShelfError
              title="The model was not changed."
              message={modelError}
              onDismiss={() => setModelError(undefined)}
            />
            <ShelfError
              title="The reasoning effort was not changed."
              message={effortChange.error}
              onDismiss={() => effortChange.setError(undefined)}
            />
          </>
        }
        label="Message to the agent"
        minHeight={80}
        className="max-h-60"
        footer={
          <>
            {voice.active ? (
              <VoiceBars voice={voice} />
            ) : (
              <>
                <AddMenu
                  onCommand={(prefix) => {
                    if (prefix === "stash") {
                      stash()
                      return
                    }
                    setText(prefix + text)
                    requestAnimationFrame(() => textarea.current?.focus())
                  }}
                  projectId={projectId}
                  onFiles={(picked) => void files.add(picked)}
                  onInsert={insert}
                  templates={library ? draft.templates : undefined}
                  onTemplate={draft.applyTemplate}
                  onSaveTemplate={text.trim() === "" ? undefined : () => draft.setSaving(true)}
                  disabled={disabled || pending}
                />
                <AutonomyPicker
                  value={autonomy}
                  projectId={projectId}
                  onChange={changeAutonomy}
                  onlyAuto={onlyInAuto(provider)}
                  disabled={disabled || pending}
                />
                {notice !== undefined ? (
                  <BriefNote key={notice.text} fades>
                    {notice.text}
                  </BriefNote>
                ) : draft.recalled?.cursor !== undefined ? (
                  <BriefNote
                    action={
                      libraryOffer.offered && (
                        <Hint label="Turns on templates and bookmarks">
                          <Button
                            type="button"
                            variant="muted"
                            size="xs"
                            disabled={libraryOffer.pending}
                            onClick={() =>
                              void libraryOffer.turnOn().then((on) => {
                                if (on) draft.setSaving(true)
                              })
                            }
                          >
                            Save as a template
                          </Button>
                        </Hint>
                      )
                    }
                  >
                    {`Prompt ${draft.recalled.cursor + 1} of ${draft.recalled.total}`}
                  </BriefNote>
                ) : (
                  <KeyHint
                    typing={!disabled && !empty}
                    suggesting={suggested !== undefined && text === ""}
                    className="mx-auto hidden min-w-0 shrink-999 overflow-hidden @2xl/composer:flex"
                  />
                )}
              </>
            )}
            <div className="ml-auto flex min-w-0 items-center gap-1">
              {!disabled && !voice.active && (
                <UsageRing
                  sessionId={sessionId}
                  provider={provider}
                  accountId={accountId}
                  usage={usage}
                  busy={busy}
                  stopped={limit !== undefined}
                />
              )}
              {!voice.active && (
                <ModelPicker
                  provider={provider}
                  value={model}
                  onChange={(choice) => inOrder(() => changeModel(choice))}
                  effort={effort}
                  onEffortChange={(next) => inOrder(() => changeEffort(next))}
                  locked={busy}
                  movesThread
                  accountId={accountId}
                  open={pickerOpen}
                  onOpenChange={setPickerOpen}
                  disabled={disabled || pending}
                />
              )}
              {!disabled && dictation && (
                <VoiceButton
                  voice={voice}
                  onTalk={draft.dictate}
                  onFocusBox={focus}
                  disabled={pending}
                />
              )}
              {busy && !disabled && empty ? (
                <StopButton onStop={() => void stop()} stopping={stopping.pending} />
              ) : (
                <>
                  {busy && !disabled && (
                    <StopButton onStop={() => void stop()} stopping={stopping.pending} />
                  )}
                  {ways.length > 0 && !disabled && !empty ? (
                    <SendMenu
                      ways={ways}
                      disabled={blocked}
                      onClosed={() => textarea.current?.focus()}
                    >
                      {sendButton}
                    </SendMenu>
                  ) : (
                    sendButton
                  )}
                </>
              )}
            </div>
          </>
        }
      />
    </form>
  )
})
