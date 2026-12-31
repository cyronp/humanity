import type { ChatMessage, SessionEvent, ToolCall } from "@humanity/contracts"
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

const REPLY = long("the last part")

const LONG_REPLY = Array.from({ length: 40 }, (_, index) =>
  [
    `## Part ${index + 1}`,
    PARAGRAPH,
    `- \`range${index}.ts\` holds the clamp\n- the page reads it`,
    "```ts\nexport const rangeOf = (days: number) => clamp(days, 1, 90)\n```",
  ].join("\n\n"),
).join("\n\n")

/** What an agent sends in one turn, with the pauses and empty pieces real ones have. */
const turn = (asked: string, reply: string): ReadonlyArray<SessionEvent> => [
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
  ...reply.match(/.{1,16}/gs)!.map((text): SessionEvent => ({ _tag: "TextDelta", text })),
  added(assistantText(thread.id, reply, 0)),
  added(turnResult(thread.id, 0)),
  { _tag: "SessionStatusChanged", status: "idle", error: null },
]

const EVENT_MS = 90

const worked = (turns: number) =>
  Array.from({ length: turns }, (_, index) => {
    const minute = -3000 + index * 10
    const steps = toolTurn(
      thread.id,
      Array.from({ length: 6 }, (_, step) => ({
        id: `heavy-${index}-${step}`,
        name: step % 3 === 0 ? "Read" : step % 3 === 1 ? "Bash" : "Edit",
        input:
          step % 3 === 0
            ? { file_path: `src/reports/part${index}.ts` }
            : step % 3 === 1
              ? { command: `npm test -- part${index}` }
              : { file_path: `src/part${index}.ts`, old_string: "a", new_string: "b" },
        output: "a line of output\n".repeat(40),
      })),
      minute + 1,
    )
    return {
      messages: [
        userText(thread.id, `Question ${index + 1}: how does part ${index + 1} work?`, minute),
        ...steps.messages,
        assistantText(
          thread.id,
          `${long(`part ${index + 1}`)}\n\n\`\`\`ts\nexport const part${index} = (days: number) => clamp(days, 1, 90)\n\`\`\``,
          minute + 3,
        ),
        turnResult(thread.id, minute + 4),
      ],
      toolCalls: steps.toolCalls,
    }
  })

const longThread = (turns: number): Scenario => {
  const past = worked(turns)
  return live(
    past.flatMap((each) => each.messages),
    past.flatMap((each) => each.toolCalls),
    8,
    LONG_REPLY,
  )
}

const live = (
  before: ReadonlyArray<ChatMessage>,
  toolCalls: ReadonlyArray<ToolCall> = [],
  everyMs = EVENT_MS,
  reply = REPLY,
): Scenario => {
  const events = pushedStream(() => snapshot({ session: thread, messages: before, toolCalls }))
  return {
    path: `/projects/${ACME}/sessions/${thread.id}`,
    handlers: {
      ...baseHandlers({ ...common, sessions: [thread, ...common.sessions] }),
      "Sessions.subscribe": events.handler,
      "Sessions.sendMessage": ({ text }: { readonly text: string }) => {
        turn(text, reply).forEach((event, index) => {
          setTimeout(() => {
            document.documentElement.dataset["event"] = `${index} ${event._tag}`
            events.push(event)
          }, index * everyMs)
        })
        return value(undefined)
      },
    },
  }
}

export const liveTurn: Readonly<Record<string, Scenario>> = {
  /** A long thread whose next message is answered piece by piece, to watch how the chat moves. */
  "live-turn": live(past),
  "live-turn-page": longThread(15),
  "live-turn-long": longThread(60),
  "live-turn-heavy": longThread(250),
  /** The same, in a thread with one short exchange. */
  "live-turn-short": live([
    userText(thread.id, "Hello", -9),
    assistantText(thread.id, "Hello! What should we look at?", -8),
    turnResult(thread.id, -8),
  ]),
}
