import {
  type AssistantBlock,
  type ChatMessage,
  type MessageContent,
  type TurnChanges,
  plural,
  replyText,
  splitReply,
  withoutGoalSignal,
} from "@humanity/contracts"
import { createContext, useContext } from "react"

export interface TranscriptActions {
  readonly onRewind?: ((message: ChatMessage) => void) | undefined
  /** Resolves to what went wrong, if anything did. */
  readonly onFork?: ((turn: TurnEnd) => Promise<string | undefined>) | undefined
  readonly working?: boolean | undefined
  readonly onUndoRewind?: ((messageId: string) => Promise<string | undefined>) | undefined
  readonly onShowTurnChanges?: ((changes: TurnChanges) => void) | undefined
}

export interface TurnEnd {
  readonly reply: string
  readonly nextMessage: ChatMessage | undefined
}

export const turnEnds = (messages: ReadonlyArray<ChatMessage>): ReadonlyMap<string, TurnEnd> => {
  const ends = new Map<string, TurnEnd>()
  let blocks: Array<AssistantBlock> = []
  let waiting: Array<{ readonly id: string; readonly reply: string }> = []
  const settle = (nextMessage: ChatMessage | undefined) => {
    for (const end of waiting) ends.set(end.id, { reply: end.reply, nextMessage })
    waiting = []
  }
  for (const message of messages) {
    const content = message.content
    if (content._tag === "user") {
      settle(message)
      blocks = []
    } else if (content._tag === "assistant" && content.parentToolUseId === null) {
      blocks.push(...content.blocks)
    } else if (content._tag === "result") {
      waiting.push({
        id: message.id,
        reply: withoutGoalSignal(replyText(splitReply(blocks).reply)),
      })
      blocks = []
    }
  }
  settle(undefined)
  return ends
}

const NO_ACTIONS: TranscriptActions = {}

export const TranscriptActionsContext = createContext<TranscriptActions>(NO_ACTIONS)

export const useTranscriptActions = (): TranscriptActions => useContext(TranscriptActionsContext)

export const undoableRewinds = (messages: ReadonlyArray<ChatMessage>): ReadonlySet<string> => {
  const undoable = new Set<string>()
  for (const message of messages) {
    if (message.content._tag === "user") undoable.clear()
    if (message.content._tag === "rewind" && message.content.undo === "available") {
      undoable.add(message.id)
    }
  }
  return undoable
}

export const rewindSummary = (content: Extract<MessageContent, { _tag: "rewind" }>): string => {
  const files = content.restored === 0 ? null : `${plural(content.restored, "file")} restored`
  const what = content.conversation ? "Rewound to before" : "Restored the files from before"
  return [`${what} “${content.message}”`, files, content.undo === "done" ? "undone" : null]
    .filter((part) => part !== null)
    .join(" · ")
}
