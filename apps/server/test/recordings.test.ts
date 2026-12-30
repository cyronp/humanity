// What the real CLIs sent, recorded against a stand-in for the model: Codex 0.180.0's app-server
// and Claude Code 2.1.358. Record again when a CLI changes what it sends.
import { assert, describe, it } from "@effect/vitest"
import { QUESTION_TOOL } from "@humanity/contracts"
import { type Cause, Deferred, Effect, Fiber, Queue, Stream } from "effect"
import { readFileSync } from "node:fs"
import type {
  AgentRun,
  AgentRunOptions,
  PermissionDecision,
  ToolPermissionRequest,
} from "../src/agent/AgentRunner.ts"
import { type CodexConnect, startCodexRun } from "../src/agent/CodexRunner.ts"
import { type Normalized, normalizeSdkMessage } from "../src/agent/normalize.ts"
import { normalizeCodexEvent } from "../src/agent/normalizeCodex.ts"
import type { CodexFailed, ServerMessage } from "../src/codex/AppServer.ts"

type Line = Readonly<Record<string, unknown>>

const recording = (name: string): ReadonlyArray<Line> =>
  readFileSync(new URL(`./recordings/${name}.jsonl`, import.meta.url), "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Line)

/** What a thread would show: its calls with how each one ended, and how the turn did. */
const shown = (all: ReadonlyArray<Normalized>) => {
  const calls = new Map<string, { tool: string; ended: string }>()
  const turns: Array<string> = []
  const unreadable: Array<string> = []
  for (const each of all) {
    if ("unreadable" in each && each.unreadable !== undefined) unreadable.push(each.unreadable)
    if (each._tag !== "Message") continue
    const { content } = each
    if (content._tag === "assistant") {
      for (const block of content.blocks) {
        if (block._tag !== "tool_use") continue
        calls.set(block.toolUseId, { tool: block.toolName, ended: "never" })
      }
    }
    if (content._tag === "tool_results") {
      for (const result of content.results) {
        const call = calls.get(result.toolUseId)
        if (call !== undefined) call.ended = result.isError ? "error" : "ok"
      }
    }
    if (content._tag === "result") turns.push(content.subtype)
  }
  return {
    calls: [...calls.values()].map(({ tool, ended }) => `${tool}: ${ended}`),
    turns,
    unreadable,
  }
}

const FITS: Readonly<Record<string, string>> = {
  Version: "1.0",
  count: "2",
  draft: "No",
  channel: "beta",
}

const answered = ({ input }: ToolPermissionRequest): PermissionDecision => {
  const { questions } = input as {
    questions: ReadonlyArray<{ question: string; link?: string }>
  }
  const answers = Object.fromEntries(
    questions.map(({ question, link }) => [
      question,
      link === undefined ? FITS[/\((\w+)\)$/.exec(question)?.[1] ?? ""] : "I opened it",
    ]),
  )
  return { behavior: "allow", updatedInput: { questions, answers } }
}

const playCodex = (
  name: string,
  canUseTool: (
    request: ToolPermissionRequest,
    run: () => AgentRun,
  ) => Effect.Effect<PermissionDecision>,
) =>
  Effect.gen(function* () {
    const lines = recording(name)
    const notifications = yield* Queue.unbounded<ServerMessage, CodexFailed | Cause.Done>()
    const interrupted = yield* Deferred.make<void>()
    const replies: Array<unknown> = []
    const notices: Array<string> = []
    const asked: Array<ToolPermissionRequest> = []

    const connect: CodexConnect = (options) =>
      Effect.gen(function* () {
        const scope = yield* Effect.scope
        const play = Effect.forEach(
          lines,
          (line) =>
            Effect.gen(function* () {
              if (typeof line["tells"] === "string") {
                const message = { method: line["tells"], params: line["params"] }
                yield* options.onNotification?.(message) ?? Effect.void
                yield* Queue.offer(notifications, message)
              }
              if (typeof line["asks"] === "string") {
                const message = { method: line["asks"], params: line["params"] }
                const asking = yield* Effect.forkIn(options.onRequest(message), scope)
                const reply = yield* Effect.raceFirst(
                  Fiber.join(asking),
                  Effect.as(Deferred.await(interrupted), undefined),
                )
                replies.push(reply?.result)
              }
            }),
          { discard: true },
        )
        return {
          cliVersion: "0.180.0",
          codexHome: undefined,
          notifications: Stream.fromQueue(notifications),
          request: (method) =>
            Effect.gen(function* () {
              if (method === "turn/start") yield* Effect.forkIn(play, scope)
              if (method === "turn/interrupt") yield* Deferred.succeed(interrupted, undefined)
              return lines.find((line) => line["answers"] === method)?.["result"] ?? {}
            }),
        }
      })

    const options: AgentRunOptions = {
      provider: "codex",
      cwd: "/work",
      configDir: undefined,
      resume: undefined,
      model: undefined,
      effort: undefined,
      extensions: { mcpServers: {}, plugins: [] },
      allowedTools: [],
      offersOpenThread: false,
      onNotice: (text) => Effect.sync(() => void notices.push(text)),
      canUseTool: (request) =>
        Effect.suspend(() => {
          asked.push(request)
          return canUseTool(request, () => run)
        }),
    }
    const run: AgentRun = yield* startCodexRun(connect)(options)
    yield* run.send({ text: "go", attachments: [] })
    const events = yield* run.messages.pipe(
      Stream.map(normalizeCodexEvent),
      Stream.takeUntil((each) => each._tag === "Message" && each.content._tag === "result"),
      Stream.runCollect,
      Effect.timeout("5 seconds"),
    )
    return { ...shown(Array.from(events)), asked, replies, notices }
  }).pipe(Effect.scoped)

describe("a recorded Codex turn", () => {
  it.live("asks about the edit of an agent it spawned, and closes every call", () =>
    Effect.gen(function* () {
      const turn = yield* playCodex("codex-subagent", () => Effect.succeed({ behavior: "allow" }))
      assert.deepStrictEqual(
        turn.asked.map(({ toolName, input }) => ({ toolName, input })),
        [
          {
            toolName: "ApplyPatch",
            input: { changes: [{ path: "/work/child.txt", kind: "add", diff: "hi\n" }] },
          },
        ],
      )
      assert.deepStrictEqual(turn.replies, [{ decision: "accept" }])
      assert.deepStrictEqual(turn.calls, ["Agent: ok", "Agent: ok"])
      assert.deepStrictEqual(turn.turns, ["success"])
      assert.deepStrictEqual(turn.unreadable, [])
    }),
  )

  it.live("ends when it is stopped while a question waits", () =>
    Effect.gen(function* () {
      const turn = yield* playCodex("codex-stop", (_request, run) =>
        Effect.andThen(run().interrupt, Effect.never),
      )
      assert.strictEqual(turn.asked.length, 1)
      assert.deepStrictEqual(turn.turns, ["interrupted"])
      assert.deepStrictEqual(turn.unreadable, [])
    }),
  )

  it.live("puts what an MCP server asks to the human, but takes no secret", () =>
    Effect.gen(function* () {
      const turn = yield* playCodex("codex-mcp", (request) =>
        Effect.succeed(
          request.toolName === QUESTION_TOOL ? answered(request) : { behavior: "allow" },
        ),
      )
      assert.deepStrictEqual(turn.replies.slice(0, 4), [
        { action: "accept", content: {}, _meta: null },
        {
          action: "accept",
          content: { channel: "beta", count: 2, draft: false, version: "1.0" },
          _meta: null,
        },
        { action: "accept", content: {}, _meta: null },
        { action: "accept", content: null, _meta: null },
      ])
      assert.deepStrictEqual(turn.replies[5], { action: "decline", content: null, _meta: null })
      assert.strictEqual(turn.notices.length, 1)
      assert.include(turn.notices[0], "asker asked for a key or password")
      assert.deepStrictEqual(turn.turns, ["success"])
      assert.deepStrictEqual(turn.unreadable, [])
    }),
  )
})

describe("a recorded Claude Code turn", () => {
  const turns = {
    "claude-allow": { calls: ["Bash: ok", "Write: ok"], turns: ["success"] },
    "claude-deny": { calls: ["Bash: error", "Write: error"], turns: ["success"] },
    "claude-stop": { calls: ["Bash: error"], turns: ["error_during_execution"] },
    "claude-mcp": {
      calls: ["mcp__asker__ask_form: ok", "mcp__asker__ask_url: ok", "mcp__asker__ask_secret: ok"],
      turns: ["success"],
    },
  }
  for (const [name, expected] of Object.entries(turns)) {
    it(`closes every call and ends: ${name}`, () => {
      assert.deepStrictEqual(shown(recording(name).map(normalizeSdkMessage)), {
        ...expected,
        unreadable: [],
      })
    })
  }
})
