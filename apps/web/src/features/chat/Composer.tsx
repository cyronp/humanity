import { useAtomSet } from "@effect/atom-react"
import {
  acceptsMessages,
  type Autonomy,
  DEFAULT_ACCOUNT,
  type Project,
  quotaExhausted,
  PROVIDER_NAMES,
  PROVIDER_STEERS,
  type QueuedMessage,
  type ReasoningEffort,
  type Session,
  type SessionUsage,
  type ToolCall,
} from "@humanity/contracts"
import { Exit } from "effect"
import { ArrowUp, Clock, CornerDownLeft, RotateCcw, Square } from "lucide-react"
import { type FormEvent, memo, type Ref, useImperativeHandle, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import type { PromptInsertion } from "@/features/extensions/prompt"
import { AutonomyPicker } from "@/features/policy/AutonomyPicker"
import { ModelPicker } from "@/features/providers/ModelPicker"
import type { ModelChoice } from "@/features/providers/models"
import {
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
import { useTemplateCommands } from "@/features/library/useTemplates"
import { VoiceBars } from "@/features/voice/VoiceBars"
import { VoiceButton } from "@/features/voice/VoiceButton"
import { useTool } from "@/features/workflow/useWorkflow"
import { AddMenu } from "./AddMenu.tsx"
import { KeyHint, SendButton, SendMenu, type SendWay, StopButton } from "./ChatBox.tsx"
import { ShelfError } from "./ComposerShelf.tsx"
import { sentMessage } from "./sentMessage.ts"
import { PromptBox, usePromptDraft } from "./PromptBox.tsx"

export interface ComposerHandle {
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

const ALT_ENTER = [isMac() ? "⌥" : "Alt", "Enter"]

export const Composer = memo(function Composer({
  session,
  project,
  usage,
  queued,
  stopped,
  suggestion,
  history,
  toolCalls,
  ref,
}: {
  readonly session: Session
  readonly project: Project
  readonly usage: SessionUsage
  readonly queued: ReadonlyArray<QueuedMessage>
  readonly stopped: string | null
  readonly suggestion: string | null
  readonly history?: ReadonlyArray<string> | undefined
  readonly toolCalls: Readonly<Record<string, ToolCall>>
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
  const autonomyChange = useAction(setAutonomyAtom)
  const updateModel = useAtomSet(setModelAtom, { mode: "promiseExit" })
  const moveThread = useAtomSet(switchProviderAtom, { mode: "promiseExit" })
  const effortChange = useAction(setEffortAtom)
  const stopping = useAction(interruptAtom)
  const [modelError, setModelError] = useState<string>()
  const [lastWay, setLastWay] = useState<Way>("usual")
  const searchFiles = useAtomSet(searchSessionFilesAtom, { mode: "promiseExit" })
  const searchSymbols = useAtomSet(searchSymbolsAtom, { mode: "promiseExit" })
  const draft = usePromptDraft({
    search: (query, recent) => searchFiles({ payload: { sessionId, query, recent } }),
    searchSymbols: (query) => searchSymbols({ payload: { sessionId, query } }),
    recentScope: projectId,
    disabled,
    persistKey: sessionId,
    projectId,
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
  const blocked = disabled || pending || lost || files.reading || empty

  const submit = async (way: Way = "usual") => {
    if (blocked || (!voice.active && draft.holdForBlanks())) return
    const said = await draft.heard()
    if (said === "") return
    setLastWay(way)
    const exit = await send({
      payload: {
        sessionId,
        text: said,
        ...draft.extras,
        ...(way === "steer" ? { steer: true } : {}),
        ...(way === "stop" ? { stopFirst: true } : {}),
        ...(way === "usual" && sendAt !== undefined ? { sendAt } : {}),
      },
    })
    if (Exit.isSuccess(exit)) {
      draft.sent()
      const waits = way === "usual" && (busy || sendAt !== undefined)
      if (!waits) sentMessage.send(sessionId)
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
    const sameAgent =
      choice.provider === provider &&
      (choice.accountId === undefined || choice.accountId === accountId)
    const exit = sameAgent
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
  const steers = PROVIDER_STEERS[provider] && files.items.length === 0
  const ways: ReadonlyArray<SendWay> = busy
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
            ? "Joins the running turn."
            : PROVIDER_STEERS[provider]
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
      sending={pending}
      timed={sendAt !== undefined}
      label={
        busy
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
          busy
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
                  : "Ask anything. / skills, @ files."
        }
        shelf={
          <>
            <ThreadRows
              session={session}
              project={project}
              queued={queued}
              usage={usage}
              limit={limit}
              exhausted={limit !== undefined && quotaExhausted(stopped, usage.plan, new Date())}
              toolCalls={toolCalls}
              actions={{
                insert: (block, label) => insert({ kind: "block", text: block, label }),
                edit: (queuedText, attached) => {
                  setText(text.trim() === "" ? queuedText : `${queuedText}\n\n${text}`)
                  if (attached.length > 0) void files.add(attached)
                  focus()
                },
                focus,
                openModelPicker: () => setPickerOpen(true),
              }}
            />
            <TemplateModelRow
              draft={draft}
              current={{ provider, model }}
              onSwitch={(wanted) => void changeModel(wanted)}
            />
            {library && draft.saving && <SaveTemplateRow draft={draft} projectId={projectId} />}
            <ShelfError
              title="Not sent."
              message={error}
              onDismiss={() => {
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
                  disabled={disabled || pending}
                />
                <KeyHint
                  typing={!disabled && !empty}
                  suggesting={suggested !== undefined && text === ""}
                  className="mx-auto hidden min-w-0 shrink-999 overflow-hidden @2xl/composer:flex"
                />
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
