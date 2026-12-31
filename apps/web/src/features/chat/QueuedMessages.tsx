import { useAtomValue } from "@effect/atom-react"
import {
  type AgentProvider,
  plural,
  PROVIDER_STEERS,
  type QueuedMessage,
  type SessionId,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowUp, CornerDownLeft, GripVertical, Paperclip, Pencil, X } from "lucide-react"
import {
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  useMemo,
  useRef,
  useState,
} from "react"
import { Hint } from "@/components/Hint"
import { IconButton } from "@/components/IconButton"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import {
  allSessionsAtom,
  editQueuedAtom,
  reorderQueueAtom,
  sendQueuedNowAtom,
  unqueueAtom,
} from "@/features/session/atoms"
import { threadNames } from "@/features/session/state"
import { reportFailure } from "@/features/session/threadFailure"
import { formatWhen } from "@/features/session/usage"
import { useAction } from "@/lib/useAction"
import { CollapsibleText } from "./CollapsibleText.tsx"
import { inOrder, moveTo, sameOrder } from "./queueOrder.ts"
import { readSentMessage } from "./sentBlocks.ts"
import { SentBlocks } from "./SentBlocks.tsx"
import { SentText } from "./SentText.tsx"
import { Reorder } from "@/components/motion/Reorder"

export const sendNowHint = (
  provider: AgentProvider,
  busy: boolean,
  message: QueuedMessage,
): string | undefined => {
  const joinsTurn = PROVIDER_STEERS[provider] && message.attachments.length === 0
  return busy && !joinsTurn ? "Sends when the turn ends" : undefined
}

const isLater = (message: QueuedMessage) =>
  message.sendAt !== undefined || message.after !== undefined

export const queuedNote = (
  message: QueuedMessage,
  now = new Date(),
  waitsFor = "another thread",
): string | undefined =>
  message.after !== undefined
    ? `Starts after ${waitsFor}`
    : message.sendAt !== undefined
      ? `Goes at ${formatWhen(message.sendAt, now)}`
      : undefined

const QUEUE_DRAG_TYPE = "application/x-humanity-queued"

const FAILED = "The queue was not changed."

const NO_MENTIONS: ReadonlyArray<string> = []

const REVEAL =
  "opacity-0 transition-opacity group-focus-within/queued:opacity-100 group-hover/queued:opacity-100 pointer-coarse:opacity-100"

export function QueuedMessages({
  sessionId,
  provider,
  busy,
  queued,
  onDone,
}: {
  readonly sessionId: SessionId
  readonly provider: AgentProvider
  readonly busy: boolean
  readonly queued: ReadonlyArray<QueuedMessage>
  readonly onDone?: (() => void) | undefined
}) {
  const [editing, setEditing] = useState<QueuedMessage>()
  const unqueue = useAction(unqueueAtom)
  const sendNow = useAction(sendQueuedNowAtom)
  const reorder = useAction(reorderQueueAtom)
  const [working, setWorking] = useState<string>()
  const [order, setOrder] = useState<ReadonlyArray<string>>()
  const [dragged, setDragged] = useState<string>()
  const list = useRef<HTMLDivElement>(null)
  const dropped = useRef(false)
  const sessions = useAtomValue(allSessionsAtom)

  const waiting = inOrder(queued, order)
  const ids = waiting.map((message) => message.id)
  const shown = editing === undefined || ids.includes(editing.id) ? waiting : [...waiting, editing]
  if (shown.length === 0) return null
  const disabled = working !== undefined
  const next = waiting.find((message) => !isLater(message))

  const change = async (
    message: QueuedMessage,
    run: (value: {
      readonly payload: { readonly sessionId: SessionId; readonly queuedId: string }
    }) => Promise<Exit.Exit<unknown, unknown>>,
  ) => {
    setWorking(message.id)
    const exit = await run({ payload: { sessionId, queuedId: message.id } })
    setWorking(undefined)
    reportFailure(sessionId, FAILED, exit)
    onDone?.()
  }
  const save = async (wanted: ReadonlyArray<string>) => {
    const before = queued.map((message) => message.id)
    if (sameOrder(before, wanted)) return setOrder(undefined)
    setOrder(wanted)
    const exit = await reorder.run({ payload: { sessionId, queuedIds: [...wanted] } })
    reportFailure(sessionId, FAILED, exit)
    setOrder(undefined)
  }

  const onHandleKey = (event: KeyboardEvent<HTMLButtonElement>, id: string, index: number) => {
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0
    if (step === 0) return
    event.preventDefault()
    if (index + step < 0 || index + step >= ids.length) return
    void save(moveTo(ids, id, index + step))
    requestAnimationFrame(() =>
      list.current?.querySelector<HTMLButtonElement>(`[data-queue-handle="${id}"]`)?.focus(),
    )
  }
  const onDragStart = (event: DragEvent<HTMLButtonElement>, id: string) => {
    event.dataTransfer.setData(QUEUE_DRAG_TYPE, id)
    event.dataTransfer.effectAllowed = "move"
    const row = event.currentTarget.closest("[role=listitem]")
    const bubble = row?.querySelector<HTMLElement>("[data-slot=bubble]")
    if (bubble != null) event.dataTransfer.setDragImage(bubble, 12, bubble.offsetHeight / 2)
    dropped.current = false
    setDragged(id)
  }

  return (
    <div
      ref={list}
      role="list"
      aria-label="Queued messages, in order"
      className="relative flex min-w-0 animate-in flex-col gap-2 duration-150 ease-out fade-in-0"
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(QUEUE_DRAG_TYPE)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = "move"
      }}
      onDrop={(event) => {
        if (dragged === undefined) return
        event.preventDefault()
        dropped.current = true
        setDragged(undefined)
        void save(ids)
      }}
    >
      <Reorder order={shown.map((message) => message.id).join(" ")} list={list}>
        {shown.map((message, index) => {
          if (editing?.id === message.id)
            return (
              <EditQueued
                key={message.id}
                sessionId={sessionId}
                message={editing}
                gone={!queued.some((item) => item.id === editing.id && item.text === editing.text)}
                onClose={() => {
                  setEditing(undefined)
                  onDone?.()
                }}
              />
            )
          const hint = sendNowHint(provider, busy, message)
          const waitsForYou = !busy && message === next
          return (
            <div
              key={message.id}
              role="listitem"
              data-motion-key={message.id}
              className={cn(
                "group/queued flex min-w-0 flex-col items-end gap-1",
                dragged === message.id && "opacity-40",
              )}
              onDragEnter={(event) => {
                if (event.currentTarget.getAnimations().length > 0) return
                if (dragged !== undefined && dragged !== message.id) {
                  setOrder(moveTo(ids, dragged, index))
                }
              }}
            >
              <QueuedBubble
                message={message}
                note={queuedNote(
                  message,
                  undefined,
                  AsyncResult.isSuccess(sessions) && message.after !== undefined
                    ? threadNames(message.after, sessions.value)
                    : undefined,
                )}
              >
                <div className="flex shrink-0 items-center gap-0.5">
                  <span className={cn("flex items-center gap-0.5", REVEAL)}>
                    {waiting.length > 1 && (
                      <Hint label="Drag to reorder">
                        <button
                          type="button"
                          draggable
                          data-queue-handle={message.id}
                          aria-label={`Move “${message.text.slice(0, 60)}”, ${index + 1} of ${waiting.length}`}
                          className="flex size-6 shrink-0 cursor-grab items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 active:cursor-grabbing"
                          onKeyDown={(event) => onHandleKey(event, message.id, index)}
                          onDragStart={(event) => onDragStart(event, message.id)}
                          onDragEnd={() => {
                            if (!dropped.current) setOrder(undefined)
                            setDragged(undefined)
                          }}
                        >
                          <GripVertical className="size-3.5" />
                        </button>
                      </Hint>
                    )}
                    <IconButton
                      type="button"
                      variant="muted"
                      size="icon-xs"
                      label="Remove"
                      disabled={disabled}
                      onClick={() => void change(message, unqueue.run)}
                    >
                      <X />
                    </IconButton>
                    <IconButton
                      type="button"
                      variant="muted"
                      size="icon-xs"
                      label="Edit"
                      disabled={disabled}
                      onClick={() => setEditing(message)}
                    >
                      <Pencil />
                    </IconButton>
                    {hint === undefined && !waitsForYou && (
                      <IconButton
                        type="button"
                        variant="muted"
                        size="icon-xs"
                        label="Send now"
                        disabled={disabled}
                        onClick={() => void change(message, sendNow.run)}
                      >
                        {busy ? <CornerDownLeft /> : <ArrowUp />}
                      </IconButton>
                    )}
                  </span>
                  {waitsForYou && (
                    <Button
                      type="button"
                      variant="muted"
                      size="xs"
                      disabled={disabled}
                      onClick={() => void change(message, sendNow.run)}
                    >
                      <ArrowUp />
                      Send
                    </Button>
                  )}
                </div>
              </QueuedBubble>
            </div>
          )
        })}
      </Reorder>
    </div>
  )
}

function QueuedBubble({
  message,
  note,
  children,
}: {
  readonly message: QueuedMessage
  readonly note: string | undefined
  readonly children: ReactNode
}) {
  const sent = useMemo(() => readSentMessage(message.text), [message.text])
  const files = message.attachments.join(", ")
  return (
    <>
      {sent.blocks.length > 0 && <SentBlocks blocks={sent.blocks} />}
      <div className="flex w-full min-w-0 items-center justify-end gap-1.5">
        {children}
        <Bubble variant="queued" align="end" className="max-w-[85%]">
          <BubbleContent className="whitespace-pre-wrap">
            {sent.text !== "" && (
              <CollapsibleText reveal={false}>
                <SentText text={sent.text} mentions={NO_MENTIONS} />
              </CollapsibleText>
            )}
            {files !== "" && (
              <span className="flex min-w-0 items-center gap-1 text-xs" title={files}>
                <Paperclip aria-label="With" className="size-3 shrink-0" />
                <span className="truncate">{files}</span>
              </span>
            )}
            {sent.text === "" && files === "" && plural(sent.blocks.length, "attachment")}
          </BubbleContent>
        </Bubble>
      </div>
      {note !== undefined && (
        <span className="max-w-[85%] truncate pr-1 text-xs text-muted-foreground" title={note}>
          {note}
        </span>
      )}
    </>
  )
}

function EditQueued({
  sessionId,
  message,
  gone,
  onClose,
}: {
  readonly sessionId: SessionId
  readonly message: QueuedMessage
  readonly gone: boolean
  readonly onClose: () => void
}) {
  const [text, setText] = useState(message.text)
  const edit = useAction(editQueuedAtom)
  const blocked = edit.pending || gone || text.trim() === ""
  const save = async () => {
    if (blocked) return
    const exit = await edit.run({
      payload: { sessionId, queuedId: message.id, original: message.text, text },
    })
    if (Exit.isSuccess(exit)) onClose()
  }
  const problem = edit.error ?? (gone ? "The original is no longer queued." : undefined)
  return (
    <div
      role="listitem"
      className="flex w-full max-w-[85%] flex-col gap-1.5 self-end rounded-xl border border-dashed border-foreground/22 p-2 pl-3.5"
    >
      <textarea
        autoFocus
        aria-label="Edit queued message"
        className="field-sizing-content max-h-60 min-h-6 w-full resize-none bg-transparent text-sm leading-relaxed outline-none"
        value={text}
        disabled={edit.pending}
        onFocus={(event) => event.target.setSelectionRange(text.length, text.length)}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault()
            event.stopPropagation()
            onClose()
          } else if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            void save()
          }
        }}
      />
      <div className="flex items-center justify-end gap-1">
        {problem !== undefined && (
          <span role="alert" className="mr-auto min-w-0 text-xs text-destructive">
            {problem}
          </span>
        )}
        <Button type="button" size="xs" variant="muted" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" size="xs" disabled={blocked} onClick={() => void save()}>
          Save
        </Button>
      </div>
    </div>
  )
}
