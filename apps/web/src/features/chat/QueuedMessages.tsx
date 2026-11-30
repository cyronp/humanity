import {
  type AgentProvider,
  type AttachmentUpload,
  PROVIDER_NAMES,
  PROVIDER_STEERS,
  type QueuedMessage,
  type SessionId,
  plural,
} from "@humanity/contracts"
import { Exit } from "effect"
import { Clock, CornerDownLeft, Paperclip, Pencil, X } from "lucide-react"
import { memo, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { IconButton } from "@/components/IconButton"
import { sendQueuedNowAtom, unqueueAtom } from "@/features/session/atoms"
import { useAction } from "@/lib/useAction"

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

export const QueuedMessages = memo(function QueuedMessages({
  sessionId,
  provider,
  busy,
  queued,
  onEdit,
}: {
  readonly sessionId: SessionId
  readonly provider: AgentProvider
  readonly busy: boolean
  readonly queued: ReadonlyArray<QueuedMessage>
  readonly onEdit: (text: string, files: ReadonlyArray<File>) => void
}) {
  const unqueue = useAction(unqueueAtom)
  const sendNow = useAction(sendQueuedNowAtom)
  const [working, setWorking] = useState<string>()
  if (queued.length === 0) return null

  const take = async (message: QueuedMessage, edit: boolean) => {
    setWorking(message.id)
    const exit = await unqueue.run({ payload: { sessionId, queuedId: message.id } })
    setWorking(undefined)
    if (edit && Exit.isSuccess(exit))
      onEdit(exit.value.text, exit.value.attachments.map(fileOfUpload))
  }
  const send = async (message: QueuedMessage) => {
    setWorking(message.id)
    await sendNow.run({ payload: { sessionId, queuedId: message.id } })
    setWorking(undefined)
  }
  const error = unqueue.error ?? sendNow.error

  return (
    <div className="flex flex-col gap-1.5">
      {error !== undefined && (
        <ErrorNote title="The queued message was not changed" message={error} />
      )}
      <div
        className="flex flex-col divide-y rounded-lg border bg-background/80 text-sm backdrop-blur-sm"
        aria-label="Queued messages"
      >
        <p className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-muted-foreground">
          <Clock className="size-3.5" />
          {busy
            ? `${plural(queued.length, "message")} will go when the agent finishes`
            : `${plural(queued.length, "message")} waiting: the agent stopped before sending ${queued.length === 1 ? "it" : "them"}`}
        </p>
        {queued.map((message) => {
          const hint = sendNowHint(provider, busy, message)
          const disabled = working !== undefined
          return (
            <div
              key={message.id}
              className="group/queued flex min-w-0 items-center gap-2 px-3 py-1.5"
            >
              <span className="min-w-0 flex-1 truncate" title={message.text}>
                {message.text}
              </span>
              {message.attachments.length > 0 && (
                <span
                  className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"
                  title={message.attachments.join(", ")}
                >
                  <Paperclip className="size-3" />
                  {message.attachments.length}
                </span>
              )}
              <div className="flex shrink-0 items-center gap-0.5">
                {hint === undefined && (
                  <IconButton
                    variant="ghost"
                    size="icon-xs"
                    label={busy ? "Send now, into the running turn" : "Send now"}
                    disabled={disabled}
                    onClick={() => void send(message)}
                  >
                    <CornerDownLeft />
                  </IconButton>
                )}
                <IconButton
                  variant="ghost"
                  size="icon-xs"
                  label="Edit"
                  tooltip="Take it back into the box to edit"
                  disabled={disabled}
                  onClick={() => void take(message, true)}
                >
                  <Pencil />
                </IconButton>
                <IconButton
                  variant="ghost"
                  size="icon-xs"
                  label="Remove"
                  disabled={disabled}
                  onClick={() => void take(message, false)}
                >
                  <X />
                </IconButton>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
})
