import type { Attachment, ChatMessage } from "@humanity/contracts"
import { dialogState } from "@/lib/dialogState"

export const contextInspector = dialogState<{ readonly sessionId: string }>()

const CHARS_PER_TOKEN = 4

export const textTokens = (text: string): number => Math.ceil(text.length / CHARS_PER_TOKEN)

export const sentAttachments = (messages: ReadonlyArray<ChatMessage>): ReadonlyArray<Attachment> =>
  messages.flatMap((message) =>
    message.content._tag === "user" ? (message.content.attachments ?? []) : [],
  )
