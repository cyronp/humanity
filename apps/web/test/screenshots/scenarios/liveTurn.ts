import type { ChatMessage, SessionEvent } from "@humanity/contracts"
import {
  assistantText,
  at,
  message,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  turnResult,
  userText,
} from "../fixtures.ts"
import { pushedStream, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { common } from "./missionControl.ts"
import { ACME } from "./world.ts"

const thread = session({
  id: "s-live",
  projectId: ACME,
  title: "Explain how the reports are built",
  branch: "main",
  status: "idle",
  updatedAt: at(0),
})

const PARAGRAPH =
  "The query reads one row per day and keeps the range out of the cache key, so two people with different ranges share it."

const long = (topic: string) =>
  [`About ${topic}.`, ...Array.from({ length: 6 }, () => PARAGRAPH)].join("\n\n")

const past = Array.from({ length: 5 }, (_, index): ReadonlyArray<ChatMessage> => {
  const minute = -60 + index * 10
  return [
    userText(thread.id, `Question ${index + 1}: how does part ${index + 1} work?`, minute),
    assistantText(thread.id, long(`part ${index + 1}`), minute + 1),
    turnResult(thread.id, minute + 2),
  ]
}).flat()

const added = (each: ChatMessage): SessionEvent => ({ _tag: "AgentMessage", message: each })

const thought = (text: string) =>
  message(
    thread.id,
    { _tag: "assistant", blocks: [{ _tag: "thinking", text }], parentToolUseId: null },
    0,
  )

const read = toolTurn(
  thread.id,
  [{ id: "t-live", name: "Read", input: { file_path: "src/reports/range.ts" }, output: "1\tx" }],
  0,
)

const reply = long("the last part")

/** What an agent sends in one turn, with the pauses and empty pieces real ones have. */
const turn = (asked: string): ReadonlyArray<SessionEvent> => [
  added(userText(thread.id, asked, 0)),
  { _tag: "SessionStatusChanged", status: "running", error: null },
  added(thought("\n")),
  { _tag: "TextDelta", text: "\n\n" },
  ...long("the plan")
    .match(/.{1,80}/gs)!
    .map((text): SessionEvent => ({ _tag: "TextDelta", text })),
  added(assistantText(thread.id, long("the plan"), 0)),
  ...read.messages.map(added),
  ...read.toolCalls.map((toolCall): SessionEvent => ({ _tag: "ToolCallFinished", toolCall })),
  added(thought("**Checking the range**")),
  ...reply.match(/.{1,80}/gs)!.map((text): SessionEvent => ({ _tag: "TextDelta", text })),
  added(assistantText(thread.id, reply, 0)),
  added(turnResult(thread.id, 0)),
  { _tag: "SessionStatusChanged", status: "idle", error: null },
]

const EVENT_MS = 90

const live = (before: ReadonlyArray<ChatMessage>): Scenario => {
  const events = pushedStream(() => snapshot({ session: thread, messages: before }))
  return {
    path: `/projects/${ACME}/sessions/${thread.id}`,
    handlers: {
      ...baseHandlers({ ...common, sessions: [thread, ...common.sessions] }),
      "Sessions.subscribe": events.handler,
      "Sessions.sendMessage": ({ text }: { readonly text: string }) => {
        turn(text).forEach((event, index) => {
          setTimeout(() => {
            document.documentElement.dataset["event"] = `${index} ${event._tag}`
            events.push(event)
          }, index * EVENT_MS)
        })
        return value(undefined)
      },
    },
  }
}

export const liveTurn: Readonly<Record<string, Scenario>> = {
  /** A long thread whose next message is answered piece by piece, to watch how the chat moves. */
  "live-turn": live(past),
  /** The same, in a thread with one short exchange. */
  "live-turn-short": live([
    userText(thread.id, "Hello", -9),
    assistantText(thread.id, "Hello! What should we look at?", -8),
    turnResult(thread.id, -8),
  ]),
}
