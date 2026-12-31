import type { SessionEvent } from "@humanity/contracts"
import { Stream } from "effect"

const TAIL = 200000
type Chunk = Extract<SessionEvent, { _tag: "ToolOutputDelta" }>
interface Output {
  text: string
  length: number
}

export class LiveOutput {
  private readonly calls = new Map<string, Output>()
  private text = ""
  private thinking = ""
  append(chunk: Chunk) {
    const old = this.calls.get(chunk.toolUseId)
    const text =
      chunk.text.length >= TAIL
        ? chunk.text.slice(-TAIL)
        : ((old?.text ?? "") + chunk.text).slice(-TAIL)
    this.calls.set(chunk.toolUseId, { text, length: (old?.length ?? 0) + chunk.text.length })
  }
  observe(event: SessionEvent) {
    if (
      event._tag !== "ToolCallFinished" &&
      event._tag !== "AgentMessage" &&
      event._tag !== "TextDelta" &&
      event._tag !== "ThinkingDelta"
    )
      return
    switch (event._tag) {
      case "ToolCallFinished":
        this.calls.delete(event.toolCall.toolUseId)
        break
      case "TextDelta":
        this.thinking = ""
        this.text += event.text
        break
      case "ThinkingDelta":
        this.thinking += event.text
        break
      case "AgentMessage": {
        const content = event.message.content
        if (content._tag === "assistant" && content.parentToolUseId === null) {
          if (content.blocks.some((b) => b._tag === "text")) this.text = ""
          if (
            content.blocks.some(
              (b) => b._tag === "text" || b._tag === "thinking" || b._tag === "tool_use",
            )
          )
            this.thinking = ""
        }
        break
      }
    }
  }
  snapshot() {
    return { draft: this.text, thinkingDraft: this.thinking }
  }
  frame(seen: Map<string, number>, only?: string) {
    const events: Chunk[] = []
    for (const [id, output] of this.calls) {
      if (only !== undefined && id !== only) continue
      const size = output.length - (seen.get(id) ?? 0)
      if (size > 0)
        events.push({ _tag: "ToolOutputDelta", toolUseId: id, text: output.text.slice(-size) })
      seen.set(id, output.length)
    }
    for (const id of seen.keys()) if (!this.calls.has(id)) seen.delete(id)
    return events
  }
}

export function streamOutput(read: () => LiveOutput | undefined, only?: string) {
  let current: LiveOutput | undefined
  const seen = new Map<string, number>()
  return Stream.tick("100 millis").pipe(
    Stream.map(() => {
      const output = read()
      if (current !== output) {
        current = output
        seen.clear()
      }
      return output?.frame(seen, only) ?? []
    }),
    Stream.filter((frame) => frame.length > 0),
  )
}
