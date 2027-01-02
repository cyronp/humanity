import { NodeServices } from "@effect/platform-node"
import type * as ClaudeSdk from "@anthropic-ai/claude-agent-sdk"
import type { CanUseTool, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk"
import { assert, describe, it } from "@effect/vitest"
import { type AgentProvider, type MessageContent, PROVIDER_STEERS } from "@humanity/contracts"
import { Deferred, Effect, Fiber, Layer, Stream } from "effect"
import { vi } from "vitest"
import {
  type AgentRun,
  type AgentRunOptions,
  AgentRunner,
  type PermissionDecision,
  type ToolPermissionRequest,
} from "../src/agent/AgentRunner.ts"
import { AgentRunnerLive } from "../src/agent/AgentRunnerLive.ts"
import { PROVIDER_TRAITS } from "../src/agent/providerTraits.ts"
import { AddedAgents } from "../src/acp/AddedAgents.ts"
import { Antigravity, antigravityProfile } from "../src/antigravity/Antigravity.ts"
import { ClaudeCode, ClaudeProbeFailed } from "../src/claude/ClaudeCode.ts"
import { CodexFailed } from "../src/codex/AppServer.ts"
import { Codex } from "../src/codex/Codex.ts"
import { Kiro, kiroProfile, KIRO_SUPERVISED } from "../src/kiro/Kiro.ts"
import type { AcpFailed } from "../src/acp/Connection.ts"
import { ServerConfig } from "../src/ServerConfig.ts"
import { capabilitiesOf } from "../src/services/providerSession.ts"
import { fakeAgent, SESSION } from "./fakeAcp.ts"
import { fakeCodex } from "./fakeCodex.ts"
import { tempDir } from "./helpers.ts"
import { eventually } from "./sessionHelpers.ts"

const sdk = vi.hoisted(() => ({
  query: undefined as ((params: unknown) => unknown) | undefined,
}))

vi.mock("@anthropic-ai/claude-agent-sdk", async (original) => ({
  ...(await original<typeof ClaudeSdk>()),
  query: (params: unknown) => sdk.query?.(params),
}))

type Answer = "allowed" | "declined" | "dropped"

interface StandIn {
  readonly runner: Layer.Layer<AgentRunner>
  readonly heard: () => string
  readonly turnBegins: (count: number) => Effect.Effect<unknown>
  readonly says: (text: string) => Effect.Effect<unknown>
  readonly asks: (id: string, command: string) => Effect.Effect<Answer, AcpFailed | CodexFailed>
  readonly ran: (id: string, output: string) => Effect.Effect<unknown>
  readonly ends: (how: "done" | "stopped" | { readonly failed: string }) => Effect.Effect<unknown>
  readonly toldToStop: () => boolean
  readonly dies: (reason: string) => Effect.Effect<unknown>
}

const until = (what: string, ready: () => boolean) =>
  eventually(
    what,
    Effect.sync(() => (ready() ? true : undefined)),
  )

const unusedClaude = ClaudeCode.layerTest(
  Effect.fail(new ClaudeProbeFailed({ reason: "Not used by this test." })),
)

const runnerWith = (own: {
  readonly codex?: Layer.Layer<Codex>
  readonly kiro?: Layer.Layer<Kiro>
  readonly antigravity?: Layer.Layer<Antigravity>
  readonly added?: Layer.Layer<AddedAgents>
}): Layer.Layer<AgentRunner> =>
  AgentRunnerLive.pipe(
    Layer.provide([
      unusedClaude,
      own.codex ?? Codex.layerTest(),
      own.kiro ?? Kiro.layerTest(),
      own.antigravity ?? Antigravity.layerTest(),
      own.added ??
        AddedAgents.layerTest({ id: "none", name: "None", connect: () => Effect.die("unused") }),
      Layer.unwrap(Effect.map(tempDir(), (home) => ServerConfig.layer({ home, port: 0 }))).pipe(
        Layer.provide(NodeServices.layer),
      ),
      NodeServices.layer,
    ]),
  )

const claude = Effect.sync((): StandIn => {
  const heard: Array<string> = []
  const events: Array<IteratorResult<unknown> | Error> = []
  let wake: (() => void) | undefined
  let stopped = false
  let turns = 0
  let decide: CanUseTool | undefined
  const asking = new AbortController()
  const push = (event: IteratorResult<unknown> | Error) =>
    Effect.sync(() => {
      events.push(event)
      wake?.()
    })
  const send = (event: Record<string, unknown>) =>
    push({ value: { session_id: "session-1", parent_tool_use_id: null, ...event }, done: false })
  const block = (content: Record<string, unknown>) =>
    send({ type: "assistant", message: { content: [content] } })

  sdk.query = (params) => {
    const { prompt, options } = params as {
      readonly prompt: AsyncIterable<SDKUserMessage>
      readonly options: { readonly canUseTool: CanUseTool }
    }
    decide = options.canUseTool
    void (async () => {
      for await (const message of prompt) {
        heard.push(JSON.stringify(message.message.content))
        turns += 1
      }
    })()
    return {
      interrupt: () => {
        stopped = true
        asking.abort()
        return Promise.resolve()
      },
      close: () => undefined,
      supportedCommands: () => Promise.resolve([]),
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          while (events.length === 0) await new Promise<void>((resolve) => (wake = resolve))
          const event = events.shift()!
          if (event instanceof Error) throw event
          return event
        },
      }),
    }
  }

  return {
    runner: runnerWith({}),
    heard: () => heard.join("\n"),
    turnBegins: (count) => until(`turn ${count}`, () => turns >= count),
    says: (text) => block({ type: "text", text }),
    asks: (id, command) =>
      Effect.andThen(
        block({ type: "tool_use", id, name: "Bash", input: { command } }),
        Effect.promise(async (): Promise<Answer> => {
          const answer = await decide!("Bash", { command }, {
            signal: asking.signal,
            toolUseID: id,
          } as Parameters<CanUseTool>[2])
          if (answer?.behavior === "allow") return "allowed"
          heard.push(answer?.behavior === "deny" ? answer.message : "")
          return asking.signal.aborted ? "dropped" : "declined"
        }),
      ),
    ran: (id, output) =>
      send({
        type: "user",
        message: {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: id, content: output }],
        },
      }),
    ends: (how) =>
      send(
        how === "done"
          ? { type: "result", subtype: "success", is_error: false, result: "" }
          : how === "stopped"
            ? { type: "result", subtype: "error_during_execution", is_error: true }
            : { type: "result", subtype: "success", is_error: true, result: how.failed },
      ),
    toldToStop: () => stopped,
    dies: (reason) => push(new Error(reason)),
  }
})

const codex = Effect.gen(function* () {
  const server = yield* fakeCodex
  const interrupted = yield* Deferred.make<void>()
  let turn = 0
  const commands = new Map<string, string>()
  const command = (id: string, status: string, output: string | null) => ({
    item: {
      type: "commandExecution",
      id,
      command: commands.get(id) ?? "",
      cwd: "/work/repo",
      status,
      aggregatedOutput: output,
      exitCode: output === null ? null : 0,
    },
  })
  const standIn: StandIn = {
    runner: runnerWith({
      codex: Layer.effect(
        Codex,
        Effect.map(Codex, (service) => ({ ...service, connect: server.connect })),
      ).pipe(Layer.provide(Codex.layerTest())),
    }),
    heard: () => JSON.stringify(server.calls),
    turnBegins: (count) =>
      until(`turn ${count}`, () => {
        turn = server.called("turn/start").length
        return turn >= count
      }),
    says: (text) =>
      server.notify("item/completed", { item: { type: "agentMessage", id: "m", text } }),
    asks: (id, line) =>
      Effect.gen(function* () {
        commands.set(id, line)
        yield* server.notify("item/started", command(id, "inProgress", null))
        const reply = yield* Effect.raceFirst(
          server.ask("item/commandExecution/requestApproval", {
            itemId: id,
            command: line,
            cwd: "/work/repo",
          }),
          Effect.as(Deferred.await(interrupted), undefined),
        )
        if (reply === undefined) return "dropped"
        yield* reply.afterwards ?? Effect.void
        return (reply.result as { readonly decision: string }).decision === "accept"
          ? "allowed"
          : "declined"
      }),
    ran: (id, output) => server.notify("item/completed", command(id, "completed", output)),
    ends: (how) =>
      server.notify("turn/completed", {
        turn: {
          id: `turn-${turn}`,
          status: how === "done" ? "completed" : how === "stopped" ? "interrupted" : "failed",
          error: typeof how === "string" ? null : { message: how.failed },
          durationMs: 5,
        },
      }),
    toldToStop: () => {
      const told = server.called("turn/interrupt").length > 0
      if (told) Effect.runSync(Deferred.succeed(interrupted, undefined))
      return told
    },
    dies: (reason) => server.stop(new CodexFailed({ reason })),
  }
  return standIn
})

const acp = (
  runnerFor: (
    connect: Effect.Success<ReturnType<typeof fakeAgent>>["connect"],
  ) => Layer.Layer<AgentRunner>,
  session: Record<string, unknown>,
) =>
  Effect.gen(function* () {
    const agent = yield* fakeAgent()
    agent.answers["session/new"] = () => ({ sessionId: SESSION, ...session })
    agent.answers["session/set_config_option"] = () => session
    agent.answers["_session/steer"] = () => ({ queued: true })
    const call = (id: string, command: string) => ({
      toolCallId: id,
      title: command,
      kind: "execute",
      rawInput: { command },
    })
    const standIn: StandIn = {
      runner: runnerFor(agent.connect),
      heard: () => JSON.stringify(agent.calls),
      turnBegins: (count) =>
        until(`turn ${count}`, () => agent.called("session/prompt").length >= count),
      says: (text) => agent.update("agent_message_chunk", { content: { type: "text", text } }),
      asks: (id, command) =>
        Effect.map(
          agent.ask("session/request_permission", {
            toolCall: call(id, command),
            options: [
              { optionId: "yes", name: "Allow", kind: "allow_once" },
              { optionId: "always", name: "Always allow", kind: "allow_always" },
              { optionId: "no", name: "Reject", kind: "reject_once" },
            ],
          }),
          (answer): Answer => {
            const { outcome } = answer as {
              readonly outcome: { readonly outcome: string; readonly optionId?: string }
            }
            if (outcome.outcome === "cancelled") return "dropped"
            assert.notStrictEqual(outcome.optionId, "always")
            return outcome.optionId === "yes" ? "allowed" : "declined"
          },
        ),
      ran: (id, output) =>
        agent.update("tool_call_update", {
          toolCallId: id,
          status: "completed",
          content: [{ type: "content", content: { type: "text", text: output } }],
        }),
      ends: (how) =>
        how === "done"
          ? agent.endTurn()
          : how === "stopped"
            ? agent.endTurn({ stopReason: "cancelled" })
            : agent.failTurn(how.failed),
      toldToStop: () => agent.notified.some(({ method }) => method === "session/cancel"),
      dies: agent.stop,
    }
    return standIn
  })

const kiro = acp(
  (connect) =>
    runnerWith({
      kiro: Layer.succeed(Kiro, {
        executable: () => "kiro-cli",
        home: "/home/me/.kiro",
        connect,
        profile: kiroProfile(() => Effect.succeed(undefined)),
        probe: () => Effect.die("unused"),
      }),
    }),
  {
    configOptions: [
      { id: KIRO_SUPERVISED.id, type: "select", currentValue: KIRO_SUPERVISED.value, options: [] },
      { id: "model", category: "model", type: "select", currentValue: "auto", options: [] },
    ],
  },
)

const antigravity = acp(
  (connect) =>
    runnerWith({
      antigravity: Layer.succeed(Antigravity, {
        executable: () => "agy",
        home: "/home/me/.gemini",
        connect,
        profile: antigravityProfile(() => Effect.succeed(undefined)),
        probe: () => Effect.die("unused"),
        planUsage: () => Effect.succeed(undefined),
      }),
    }),
  {
    modes: { currentModeId: "default", availableModes: [{ id: "default" }] },
    configOptions: [{ id: "mode", type: "select", currentValue: "default", options: [] }],
  },
)

const added = acp(
  (connect) =>
    runnerWith({ added: AddedAgents.layerTest({ id: "goose", name: "Goose", connect }) }),
  {
    configOptions: [
      { id: "model", category: "model", type: "select", currentValue: "gpt-5", options: [] },
    ],
  },
)

const STAND_INS: Readonly<Record<AgentProvider, Effect.Effect<StandIn>>> = {
  "claude-code": claude,
  codex,
  kiro,
  antigravity,
  acp: added,
}

const allow: AgentRunOptions["canUseTool"] = () => Effect.succeed({ behavior: "allow" })

const withRun = <A, E>(
  provider: AgentProvider,
  canUseTool: (request: ToolPermissionRequest) => Effect.Effect<PermissionDecision>,
  body: (agent: StandIn, run: AgentRun) => Effect.Effect<A, E>,
) =>
  Effect.gen(function* () {
    const agent = yield* STAND_INS[provider]
    const context = yield* Layer.build(agent.runner)
    const run = yield* Effect.flatMap(AgentRunner, (runner) =>
      runner.start({
        provider,
        cwd: process.cwd(),
        configDir: undefined,
        resume: undefined,
        model: undefined,
        effort: undefined,
        extensions: { mcpServers: {}, plugins: [] },
        allowedTools: [],
        offersOpenThread: false,
        trustProjectSettings: true,
        inAutoMode: true,
        canUseTool,
      }),
    ).pipe(Effect.provide(context))
    return yield* body(agent, run)
  }).pipe(Effect.scoped)

const isEnd = (content: MessageContent) => content._tag === "result"

const shownUntilEnds = (provider: AgentProvider, run: AgentRun, ends = 1) => {
  let seen = 0
  return run.messages.pipe(
    Stream.map(PROVIDER_TRAITS[provider].normalize),
    Stream.takeUntil((each) => each._tag === "Message" && isEnd(each.content) && ++seen >= ends),
    Stream.runCollect,
    Effect.timeout("5 seconds"),
    Effect.map((all) =>
      Array.from(all).flatMap((each) => (each._tag === "Message" ? [each.content] : [])),
    ),
  )
}

const textOf = (shown: ReadonlyArray<MessageContent>) =>
  shown
    .flatMap((content) => (content._tag === "assistant" ? content.blocks : []))
    .flatMap((block) => (block._tag === "text" ? [block.text] : []))

const callsOf = (shown: ReadonlyArray<MessageContent>) =>
  shown
    .flatMap((content) => (content._tag === "assistant" ? content.blocks : []))
    .flatMap((block) => (block._tag === "tool_use" ? [[block.toolUseId, block.toolName]] : []))

const endsOf = (shown: ReadonlyArray<MessageContent>) =>
  shown.flatMap((content) => (content._tag === "result" ? [content] : []))

const say = (text: string) => ({ text, attachments: [] })

for (const provider of Object.keys(STAND_INS) as Array<AgentProvider>) {
  describe(`what every provider keeps to: ${provider}`, () => {
    it.live("shows what the agent said and ends the turn once", () =>
      withRun(provider, allow, (agent, run) =>
        Effect.gen(function* () {
          yield* run.send(say("Fix the bug"))
          yield* agent.turnBegins(1)
          assert.include(agent.heard(), "Fix the bug")
          yield* agent.says("Fixed.")
          yield* agent.ends("done")
          const shown = yield* shownUntilEnds(provider, run)
          assert.deepStrictEqual(textOf(shown), ["Fixed."])
          assert.deepStrictEqual(
            endsOf(shown).map(({ subtype, isError }) => ({ subtype, isError })),
            [{ subtype: "success", isError: false }],
          )
        }),
      ),
    )

    it.live("asks Humanity once about a command, under the id it shows", () => {
      const asked: Array<ToolPermissionRequest> = []
      return withRun(
        provider,
        (request) => {
          asked.push(request)
          return Effect.succeed({ behavior: "allow" })
        },
        (agent, run) =>
          Effect.gen(function* () {
            yield* run.send(say("Test it"))
            yield* agent.turnBegins(1)
            assert.strictEqual(yield* agent.asks("call-1", "npm test"), "allowed")
            yield* agent.ran("call-1", "10 passed")
            yield* agent.ends("done")
            const shown = yield* shownUntilEnds(provider, run)
            assert.deepStrictEqual(
              asked.map(({ toolName, toolUseId, input }) => [
                toolName,
                toolUseId,
                input["command"],
              ]),
              [["Bash", "call-1", "npm test"]],
            )
            assert.deepStrictEqual(callsOf(shown), [["call-1", "Bash"]])
            const results = shown.flatMap((content) =>
              content._tag === "tool_results" ? content.results : [],
            )
            assert.deepStrictEqual(
              results.map(({ toolUseId, isError }) => [toolUseId, isError]),
              [["call-1", false]],
            )
          }),
      )
    })

    it.live("declines a call and tells the agent the human's reason", () =>
      withRun(
        provider,
        () => Effect.succeed({ behavior: "deny", message: "Keep the build folder." }),
        (agent, run) =>
          Effect.gen(function* () {
            yield* run.send(say("Clean up"))
            yield* agent.turnBegins(1)
            assert.strictEqual(yield* agent.asks("call-1", "rm -rf build"), "declined")
            yield* agent.ends("done")
            yield* run.send(say("Go on"))
            yield* agent.turnBegins(2)
            assert.include(agent.heard(), "Keep the build folder.")
          }),
      ),
    )

    it.live("drops a waiting question when stopped, and takes the next message", () =>
      Effect.gen(function* () {
        const reached = yield* Deferred.make<void>()
        yield* withRun(
          provider,
          () => Effect.andThen(Deferred.succeed(reached, undefined), Effect.never),
          (agent, run) =>
            Effect.gen(function* () {
              yield* run.send(say("Test it"))
              yield* agent.turnBegins(1)
              yield* agent.says("On it.")
              const asking = yield* Effect.forkChild(agent.asks("call-1", "npm test"))
              yield* Deferred.await(reached)
              yield* run.interrupt
              yield* until("the agent is told to stop", agent.toldToStop)
              assert.strictEqual(yield* Fiber.join(asking), "dropped")
              yield* agent.ends("stopped")
              yield* run.send(say("Only look"))
              yield* agent.turnBegins(2)
              assert.include(agent.heard(), "Only look")
              yield* agent.ends("done")
              const ends = endsOf(yield* shownUntilEnds(provider, run, 2))
              assert.notStrictEqual(ends[0]?.subtype, "success")
              assert.strictEqual(ends[1]?.subtype, "success")
            }),
        )
      }),
    )

    it.live("ends a turn that failed with the reason", () =>
      withRun(provider, allow, (agent, run) =>
        Effect.gen(function* () {
          yield* run.send(say("Fix the bug"))
          yield* agent.turnBegins(1)
          yield* agent.ends({ failed: "The model is not available." })
          const [end] = endsOf(yield* shownUntilEnds(provider, run))
          assert.strictEqual(end?.isError, true)
          assert.include(end?.text ?? "", "The model is not available.")
        }),
      ),
    )

    it.live("fails the run with the reason when the process dies", () =>
      withRun(provider, allow, (agent, run) =>
        Effect.gen(function* () {
          yield* run.send(say("Fix the bug"))
          yield* agent.turnBegins(1)
          yield* agent.dies("The agent stopped unexpectedly.")
          const failure = yield* Effect.flip(Stream.runDrain(run.messages)).pipe(
            Effect.timeout("5 seconds"),
          )
          assert.include(failure.message, "The agent stopped unexpectedly.")
        }),
      ),
    )

    it.live("keeps going when something arrives after the turn ended", () =>
      withRun(provider, allow, (agent, run) =>
        Effect.gen(function* () {
          yield* run.send(say("Test it"))
          yield* agent.turnBegins(1)
          yield* agent.asks("call-1", "npm test")
          yield* agent.ends("done")
          yield* agent.ran("call-1", "late")
          yield* run.send(say("Again"))
          yield* agent.turnBegins(2)
          yield* agent.says("Fine.")
          yield* agent.ends("done")
          const shown = yield* shownUntilEnds(provider, run, 2)
          assert.strictEqual(endsOf(shown).length, 2)
          assert.include(textOf(shown), "Fine.")
        }),
      ),
    )

    it.live("takes a message while it works, as its capabilities say", () =>
      withRun(provider, allow, (agent, run) =>
        Effect.gen(function* () {
          const { steering } = capabilitiesOf(provider, run)
          assert.strictEqual(steering !== "none", PROVIDER_STEERS[provider])
          if (!PROVIDER_STEERS[provider]) return
          yield* run.send(say("Fix the bug"))
          yield* agent.turnBegins(1)
          const taken = yield* run.steer?.(say("Leave the tests alone")) ??
            Effect.succeed("rejected" as const)
          assert.notStrictEqual(taken, "rejected")
          yield* until("the message arrives", () => agent.heard().includes("Leave the tests alone"))
        }),
      ),
    )
  })
}

describe("an agent the human added", () => {
  const problemWhen = (options: Partial<AgentRunOptions>) =>
    Effect.gen(function* () {
      const agent = yield* STAND_INS.acp
      const context = yield* Layer.build(agent.runner)
      const run = yield* Effect.flatMap(AgentRunner, (runner) =>
        runner.start({
          provider: "acp",
          cwd: process.cwd(),
          configDir: undefined,
          resume: undefined,
          model: "goose",
          effort: undefined,
          extensions: { mcpServers: {}, plugins: [] },
          allowedTools: [],
          offersOpenThread: false,
          trustProjectSettings: true,
          inAutoMode: true,
          canUseTool: allow,
          ...options,
        }),
      ).pipe(Effect.provide(context))
      const error = yield* Effect.flip(Stream.runDrain(run.messages))
      assert.strictEqual(agent.heard(), "[]")
      return error.message
    }).pipe(Effect.scoped)

  it.live("does not start outside Auto mode", () =>
    Effect.map(problemWhen({ inAutoMode: false }), (problem) =>
      assert.include(problem, "Auto mode"),
    ),
  )

  it.live("does not start in a repository whose agent settings are not trusted", () =>
    Effect.map(problemWhen({ trustProjectSettings: false }), (problem) =>
      assert.include(problem, "agent settings"),
    ),
  )
})
