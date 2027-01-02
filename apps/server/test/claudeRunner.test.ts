import { NodeServices } from "@effect/platform-node"
import type * as ClaudeSdk from "@anthropic-ai/claude-agent-sdk"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Stream } from "effect"
import { vi } from "vitest"
import { AddedAgents } from "../src/acp/AddedAgents.ts"
import { type AgentRunOptions, AgentRunner } from "../src/agent/AgentRunner.ts"
import { AgentRunnerLive } from "../src/agent/AgentRunnerLive.ts"
import { Antigravity } from "../src/antigravity/Antigravity.ts"
import { ClaudeCode, ClaudeProbeFailed } from "../src/claude/ClaudeCode.ts"
import { Codex } from "../src/codex/Codex.ts"
import { Kiro } from "../src/kiro/Kiro.ts"
import { ServerConfig } from "../src/ServerConfig.ts"
import { tempDir } from "./helpers.ts"

const sdk = vi.hoisted(() => ({
  query: undefined as ((params: { readonly options: ClaudeSdk.Options }) => unknown) | undefined,
}))

vi.mock("@anthropic-ai/claude-agent-sdk", async (original) => ({
  ...(await original<typeof ClaudeSdk>()),
  query: (params: { readonly options: ClaudeSdk.Options }) => sdk.query?.(params),
}))

const runner = AgentRunnerLive.pipe(
  Layer.provide(NodeServices.layer),
  Layer.provide([
    ClaudeCode.layerTest(Effect.fail(new ClaudeProbeFailed({ reason: "Not used by this test." }))),
    Codex.layerTest(),
    Kiro.layerTest(),
    Antigravity.layerTest(),
    AddedAgents.layerTest({ id: "none", name: "None", connect: () => Effect.die("unused") }),
    Layer.unwrap(Effect.map(tempDir(), (home) => ServerConfig.layer({ home, port: 0 }))).pipe(
      Layer.provide(NodeServices.layer),
    ),
  ]),
)

/** Runs Claude Code against what it would send, and gives back what it was started with. */
const runThrough = (
  events: ReadonlyArray<Record<string, unknown>>,
  options: Partial<AgentRunOptions>,
  commands: ReadonlyArray<ClaudeSdk.SlashCommand> = [],
) =>
  Effect.gen(function* () {
    let started: ClaudeSdk.Options | undefined
    sdk.query = ({ options: given }) => {
      started = given
      return {
        close: () => undefined,
        supportedCommands: () => Promise.resolve(commands),
        async *[Symbol.asyncIterator]() {
          await new Promise((resolve) => setTimeout(resolve, 20))
          for (const event of events) yield { session_id: "s", parent_tool_use_id: null, ...event }
        },
      }
    }
    const context = yield* Layer.build(runner)
    const run = yield* Effect.flatMap(AgentRunner, ({ start }) =>
      start({
        provider: "claude-code",
        cwd: process.cwd(),
        configDir: undefined,
        resume: undefined,
        model: undefined,
        effort: undefined,
        extensions: { mcpServers: {}, plugins: [] },
        allowedTools: [],
        offersOpenThread: false,
        canUseTool: () => Effect.succeed({ behavior: "allow" }),
        ...options,
      }),
    ).pipe(Effect.provide(context))
    yield* Stream.runDrain(run.messages)
    return started
  }).pipe(Effect.scoped)

describe("Claude Code's run", () => {
  it.live("says which commands it takes, and again when they change", () =>
    Effect.gen(function* () {
      const offered: Array<ReadonlyArray<string>> = []
      const command = (name: string) => ({ name, description: "", argumentHint: "" })
      yield* runThrough(
        [
          {
            type: "system",
            subtype: "commands_changed",
            commands: [command("changelog"), command("release")],
          },
        ],
        {
          onCommands: (commands) =>
            Effect.sync(() => void offered.push(commands.map(({ name }) => name))),
        },
        [command("changelog"), { ...command("config"), builtin: true }],
      )
      assert.deepStrictEqual(offered, [["changelog"], ["changelog", "release"]])
    }),
  )
})
