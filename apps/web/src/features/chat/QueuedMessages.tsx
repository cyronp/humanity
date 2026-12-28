import {
  type AgentProvider,
  type AttachmentUpload,
  PROVIDER_NAMES,
  PROVIDER_STEERS,
  type QueuedMessage,
  type SessionId,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import {
  ArrowUp,
  ChevronDown,
  Clock,
  CornerDownLeft,
  GripVertical,
  Paperclip,
  Pencil,
  X,
} from "lucide-react"
import { type DragEvent, type KeyboardEvent, useRef, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { reorderQueueAtom, sendQueuedNowAtom, unqueueAtom } from "@/features/session/atoms"
import { formatWhen } from "@/features/session/usage"
import { useAction } from "@/lib/useAction"
import { ShelfError, ShelfRow } from "./ComposerShelf.tsx"
import { inOrder, moveTo, sameOrder } from "./queueOrder.ts"

export const fileOfUpload = (upload: AttachmentUpload): File => {
  const bytes = Uint8Array.from(atob(upload.data), (char) => char.charCodeAt(0))
  return new File([bytes], upload.name)
}

export const sendNowHint = (
  provider: AgentProvider,
  busy: boolean,
  message: QueuedMessage,
): string | undefined => {
  if (!busy) return undefined
  if (!PROVIDER_STEERS[provider]) {
    return `${PROVIDER_NAMES[provider]} cannot take a message while it works. This one goes when the turn ends.`
  }
  if (message.attachments.length > 0) return "A message with attachments goes when the turn ends."
  return undefined
}

export interface QueueLine {
  readonly title: string
  readonly detail: string
}

export const queueLine = (
  provider: AgentProvider,
  busy: boolean,
  queued: ReadonlyArray<QueuedMessage>,
  now = new Date(),
): QueueLine | undefined => {
  const [first] = queued
  if (first === undefined) return undefined
  const next = queued.find((message) => message.sendAt === undefined)
  const shown = next ?? first
  const at = shown.sendAt === undefined ? undefined : formatWhen(shown.sendAt, now)
  if (queued.length === 1) {
    if (at !== undefined) return { title: `Goes at ${at}.`, detail: shown.text }
    if (!busy) return { title: "1 waiting.", detail: shown.text }
    return {
      title: "Next:",
      detail: PROVIDER_STEERS[provider]
        ? shown.text
        : `${shown.text} (${PROVIDER_NAMES[provider]} takes it when the turn ends)`,
    }
  }
  return {
    title: `${queued.length} ${busy || at !== undefined ? "queued" : "waiting"}.`,
    detail: at === undefined ? `Next: ${shown.text}` : `At ${at}: ${shown.text}`,
  }
}

const QUEUE_DRAG_TYPE = "application/x-humanity-queued"

export function QueuedMessages({
  sessionId,
  provider,
  busy,
  queued,
  onEdit,
  onDone,
}: {
  readonly sessionId: SessionId
  readonly provider: AgentProvider
  readonly busy: boolean
  readonly queued: ReadonlyArray<QueuedMessage>
  readonly onEdit?: ((text: string, files: ReadonlyArray<File>) => void) | undefined
  readonly onDone?: (() => void) | undefined
}) {
  const unqueue = useAction(unqueueAtom)
  const sendNow = useAction(sendQueuedNowAtom)
  const reorder = useAction(reorderQueueAtom)
  const [working, setWorking] = useState<string>()
  const [open, setOpen] = useState(false)
  const [order, setOrder] = useState<ReadonlyArray<string>>()
  const [dragged, setDragged] = useState<string>()
  const list = useRef<HTMLDivElement>(null)
  const dropped = useRef(false)

  const shown = inOrder(queued, order)
  const line = queueLine(provider, busy, shown)
  if (line === undefined) return null
  const ids = shown.map((message) => message.id)
  const disabled = working !== undefined
  const [only] = shown.length === 1 ? shown : []
  const next = shown.find((message) => message.sendAt === undefined)

  const take = async (message: QueuedMessage, edit: boolean) => {
    setWorking(message.id)
    const exit = await unqueue.run({ payload: { sessionId, queuedId: message.id } })
    setWorking(undefined)
    if (edit && Exit.isSuccess(exit)) {
      onEdit?.(exit.value.text, exit.value.attachments.map(fileOfUpload))
    } else {
      onDone?.()
    }
  }
  const send = async (message: QueuedMessage) => {
    setWorking(message.id)
    await sendNow.run({ payload: { sessionId, queuedId: message.id } })
    setWorking(undefined)
    onDone?.()
  }
  const save = async (wanted: ReadonlyArray<string>) => {
    const before = queued.map((message) => message.id)
    if (sameOrder(before, wanted)) return setOrder(undefined)
    setOrder(wanted)
    await reorder.run({ payload: { sessionId, queuedIds: [...wanted] } })
    setOrder(undefined)
  }

  const actions = (message: QueuedMessage, withSend = true) => {
    const hint = sendNowHint(provider, busy, message)
    return (
      <>
        {message.attachments.length > 0 && (
          <span
            className="flex items-center gap-1 px-1 text-xs text-muted-foreground"
            title={[...message.attachments, ...(hint === undefined ? [] : [hint])].join("\n")}
          >
            <Paperclip className="size-3" />
            {message.attachments.length}
          </span>
        )}
        {withSend && hint === undefined && (
          <IconButton
            type="button"
            variant="muted"
            size="icon-xs"
            label={busy ? "Send now, into the running turn" : "Send now"}
            disabled={disabled}
            onClick={() => void send(message)}
          >
            {busy ? <CornerDownLeft /> : <ArrowUp />}
          </IconButton>
        )}
        {onEdit !== undefined && (
          <IconButton
            type="button"
            variant="muted"
            size="icon-xs"
            label="Edit"
            tooltip="Take it back into the box to edit"
            disabled={disabled}
            onClick={() => void take(message, true)}
          >
            <Pencil />
          </IconButton>
        )}
        <IconButton
          type="button"
          variant="muted"
          size="icon-xs"
          label="Remove"
          disabled={disabled}
          onClick={() => void take(message, false)}
        >
          <X />
        </IconButton>
      </>
    )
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
    const row = event.currentTarget.parentElement
    if (row !== null) event.dataTransfer.setDragImage(row, 12, row.offsetHeight / 2)
    dropped.current = false
    setDragged(id)
  }

  const error = unqueue.error ?? sendNow.error ?? reorder.error
  return (
    <>
      <div className="flex flex-col">
        <ShelfRow
          role="group"
          label="Queued messages"
          icon={<Clock />}
          title={open && only === undefined ? `${shown.length} queued` : line.title}
          detail={
            open && only === undefined
              ? busy
                ? "for when the agent finishes"
                : "until you send the next one"
              : line.detail
          }
        >
          {!busy && next !== undefined && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="mr-0.5"
              disabled={disabled}
              title={
                only === undefined
                  ? "Send the next one. The others follow, turn by turn."
                  : undefined
              }
              onClick={() => void send(next)}
            >
              <ArrowUp />
              Send
            </Button>
          )}
          {only !== undefined ? (
            actions(only, busy || next === undefined)
          ) : (
            <IconButton
              type="button"
              variant="muted"
              size="icon-xs"
              label={open ? "Close the list" : "Show every queued message"}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
            </IconButton>
          )}
        </ShelfRow>
        {open && only === undefined && (
          <ScrollArea viewportClassName="max-h-60">
            <div
              ref={list}
              role="list"
              aria-label="Queued messages, in order"
              className="flex flex-col pb-1"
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
              {shown.map((message, index) => (
                <div
                  key={message.id}
                  role="listitem"
                  className={cn(
                    "flex min-h-7 min-w-0 items-center gap-2 pr-1.5 pl-3.75 text-xs/4.5",
                    dragged === message.id && "opacity-40",
                  )}
                  onDragEnter={() => {
                    if (dragged !== undefined && dragged !== message.id) {
                      setOrder(moveTo(ids, dragged, index))
                    }
                  }}
                >
                  <button
                    type="button"
                    draggable
                    data-queue-handle={message.id}
                    aria-label={`Move “${message.text.slice(0, 60)}”, ${index + 1} of ${shown.length}`}
                    title="Drag to reorder, or use the arrow keys"
                    className="-mx-0.5 flex shrink-0 cursor-grab rounded-sm text-muted-foreground/60 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 active:cursor-grabbing"
                    onKeyDown={(event) => onHandleKey(event, message.id, index)}
                    onDragStart={(event) => onDragStart(event, message.id)}
                    onDragEnd={() => {
                      if (!dropped.current) setOrder(undefined)
                      setDragged(undefined)
                    }}
                  >
                    <GripVertical className="size-3.5" />
                  </button>
                  <span className="min-w-0 flex-1 truncate text-foreground" title={message.text}>
                    {message.sendAt !== undefined && (
                      <span className="text-muted-foreground tabular-nums">
                        {formatWhen(message.sendAt)}{" "}
                      </span>
                    )}
                    {message.text}
                  </span>
                  <div className="flex shrink-0 items-center gap-0.5">{actions(message)}</div>
                </div>
              ))}
            </div>
          </ScrollArea>
        )}
      </div>
      <ShelfError
        title="The queue was not changed."
        message={error}
        onDismiss={() => {
          unqueue.setError(undefined)
          sendNow.setError(undefined)
          reorder.setError(undefined)
        }}
      />
    </>
  )
}
