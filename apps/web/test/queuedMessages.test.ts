import { describe, expect, it } from "vitest"
import { sendNowHint } from "@/features/chat/QueuedMessages"

const message = (attachments: ReadonlyArray<string> = []) => ({
  id: "q1",
  text: "next",
  attachments,
  createdAt: "2026-11-30T00:00:00.000Z",
})

describe("sendNowHint", () => {
  it("offers Send now whenever the agent is idle", () => {
    expect(sendNowHint("antigravity", false, message(["a.png"]))).toBeUndefined()
  })

  it("offers it during a turn only to agents that take a message mid-turn, without files", () => {
    expect(sendNowHint("claude-code", true, message())).toBeUndefined()
    expect(sendNowHint("codex", true, message())).toBeUndefined()
    expect(sendNowHint("antigravity", true, message())).toBeUndefined()
    expect(sendNowHint("claude-code", true, message(["a.png"]))).toBe("Sends when the turn ends")
    expect(sendNowHint("antigravity", true, message(["a.png"]))).toBe("Sends when the turn ends")
  })
})
