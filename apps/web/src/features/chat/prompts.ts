import { isFromHuman, replyText } from "@humanity/contracts"
import { type TranscriptItem, thoughtPreview, turnParts } from "./turns.ts"

type Turn = Extract<TranscriptItem, { _tag: "turn" }>

export interface IndexedPrompt {
  readonly id: string
  readonly title: string
  readonly turns: ReadonlyArray<Turn>
}

export const promptsIn = (items: ReadonlyArray<TranscriptItem>): ReadonlyArray<IndexedPrompt> => {
  const prompts: Array<IndexedPrompt & { readonly turns: Array<Turn> }> = []
  for (const item of items) {
    if (item._tag === "turn") {
      prompts.at(-1)?.turns.push(item)
      continue
    }
    const content = item.message.content
    if (content._tag !== "user" || !isFromHuman(content)) continue
    prompts.push({
      id: item.id,
      title:
        thoughtPreview(content.text) ||
        (content.attachments ?? []).map((attachment) => attachment.name).join(", ") ||
        "Empty message",
      turns: [],
    })
  }
  return prompts
}

/** The prompts in view, and the ones whose reply is. */
export const promptsOnScreen = (
  prompts: ReadonlyArray<IndexedPrompt>,
  visible: ReadonlyArray<string>,
): ReadonlySet<string> => {
  const shown = new Set(visible)
  return new Set(
    prompts
      .filter(({ id, turns }) => shown.has(id) || turns.some((turn) => shown.has(turn.id)))
      .map(({ id }) => id),
  )
}

export const replyOf = (prompt: IndexedPrompt): string | undefined => {
  for (const turn of prompt.turns.toReversed()) {
    const text = thoughtPreview(replyText(turnParts(turn.messages).reply))
    if (text !== "") return text
  }
  return undefined
}

export const windowAround = (
  count: number,
  at: number,
  size: number,
): { readonly start: number; readonly end: number } => {
  const start = Math.max(0, Math.min(at - Math.floor(size / 2), count - size))
  return { start, end: Math.min(count, start + size) }
}
