import { type ChatMessage, type MessageContent, SessionId } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { promptsIn, replyOf, windowAround } from "@/features/chat/prompts"
import { transcriptItems } from "@/features/chat/turns"

const message = (id: string, content: MessageContent) =>
  ({
    id,
    sessionId: SessionId.make("s1"),
    content,
    createdAt: "2026-12-27T10:00:00.000Z",
  }) satisfies ChatMessage

const asked = (id: string, text: string) => message(id, { _tag: "user", text })
const answered = (id: string, ...texts: ReadonlyArray<string>) =>
  message(id, {
    _tag: "assistant",
    parentToolUseId: null,
    blocks: texts.map((text) => ({ _tag: "text", text })),
  })

const index = (...messages: ReadonlyArray<ChatMessage>) => promptsIn(transcriptItems(messages))

describe("promptsIn", () => {
  it("lists each prompt by its first line, with the reply that followed it", () => {
    const prompts = index(
      asked("u1", "\n# Round the **totals**\nand add a test"),
      answered("a1", "**Done.** They round to cents.\n\nMore below."),
      asked("u2", "Thanks"),
    )
    expect(prompts.map(({ id, title }) => [id, title])).toEqual([
      ["u1", "Round the totals"],
      ["u2", "Thanks"],
    ])
    expect(prompts.map(replyOf)).toEqual(["Done. They round to cents.", undefined])
  })

  it("names a prompt without text by its files", () => {
    const [prompt] = index(
      message("u1", {
        _tag: "user",
        text: "",
        attachments: [
          { id: "f1", name: "cart.png", kind: "image", mediaType: "image/png", size: 10 },
        ],
      }),
    )
    expect(prompt?.title).toBe("cart.png")
  })

  it("leaves out what came before the first prompt", () => {
    expect(index(answered("a0", "Hello"), asked("u1", "Hi")).map(({ id }) => id)).toEqual(["u1"])
  })
})

describe("windowAround", () => {
  it("keeps the current one inside a window that never runs past the ends", () => {
    expect(windowAround(5, 3, 20)).toEqual({ start: 0, end: 5 })
    expect(windowAround(60, 0, 20)).toEqual({ start: 0, end: 20 })
    expect(windowAround(60, 30, 20)).toEqual({ start: 20, end: 40 })
    expect(windowAround(60, 59, 20)).toEqual({ start: 40, end: 60 })
  })
})
