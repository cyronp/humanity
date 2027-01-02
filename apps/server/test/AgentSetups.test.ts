import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { type AgentSetup, launchOptionsProblem, NO_AGENT_SETUP } from "@humanity/contracts"
import { Effect, Layer } from "effect"
import { readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import {
  claudeLaunchOptions,
  setupArgs,
  setupVariables,
  withExtraModels,
} from "../src/agent/agentSetup.ts"
import { ServerConfig } from "../src/ServerConfig.ts"
import { AgentSetups } from "../src/services/AgentSetups.ts"
import { tempDir } from "./helpers.ts"

const setups = (home: string) =>
  AgentSetups.layer.pipe(
    Layer.provideMerge(ServerConfig.layer({ home, port: 0 })),
    Layer.provideMerge(NodeServices.layer),
  )

const ROUTER: AgentSetup = {
  variables: [{ name: "ANTHROPIC_BASE_URL", value: "https://router.test" }],
  options: `--add-dir "../my shared" --debug=api`,
  models: [{ value: "vendor/model", name: "" }],
  backupModel: "sonnet",
}

describe("AgentSetups", () => {
  it.live("keeps an agent's setup in an owner-only file, and uses it from the next start on", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const all = yield* AgentSetups
        assert.deepStrictEqual(yield* all.get("claude-code", null), NO_AGENT_SETUP)
        yield* all.set("claude-code", null, ROUTER)
        yield* all.set("acp", "goose", {
          ...NO_AGENT_SETUP,
          variables: [{ name: "GOOSE_PROVIDER", value: "ollama" }],
        })
        assert.deepStrictEqual(setupVariables("claude-code"), {
          ANTHROPIC_BASE_URL: "https://router.test",
        })
        assert.deepStrictEqual(claudeLaunchOptions(), {
          extraArgs: { debug: "api" },
          additionalDirectories: ["../my shared"],
        })
        assert.deepStrictEqual(setupArgs("claude-code"), [
          "--add-dir",
          "../my shared",
          "--debug=api",
        ])
        assert.deepStrictEqual(setupVariables("codex"), {})
        assert.deepStrictEqual(setupVariables("acp", "goose"), { GOOSE_PROVIDER: "ollama" })
        assert.deepStrictEqual(setupVariables("acp", "other"), {})
        assert.deepStrictEqual(
          withExtraModels(
            [{ value: "opus", displayName: "Opus", description: "" }],
            "claude-code",
          ).map(({ value, displayName }) => [value, displayName]),
          [
            ["opus", "Opus"],
            ["vendor/model", "vendor/model"],
          ],
        )
      }).pipe(Effect.provide(setups(home)))

      const file = join(home, "agent-setups.json")
      if (process.platform !== "win32") assert.strictEqual(statSync(file).mode & 0o777, 0o600)
      yield* Effect.gen(function* () {
        const all = yield* AgentSetups
        assert.deepStrictEqual(yield* all.get("claude-code", null), ROUTER)
        yield* all.set("claude-code", null, NO_AGENT_SETUP)
      }).pipe(Effect.provide(setups(home)))
      assert.deepStrictEqual(Object.keys(JSON.parse(readFileSync(file, "utf8")) as object), [
        "acp:goose",
      ])
    }),
  )

  it.live("takes nothing that is not its to set", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const all = yield* AgentSetups
        const problemOf = (setup: Partial<AgentSetup>) =>
          Effect.map(
            Effect.flip(all.set("codex", null, { ...NO_AGENT_SETUP, ...setup })),
            (error) => error.reason,
          )
        assert.include(
          yield* problemOf({ variables: [{ name: "CODEX_HOME", value: "/x" }] }),
          "account",
        )
        assert.include(
          yield* problemOf({
            variables: [
              { name: "A", value: "1" },
              { name: "A ", value: "2" },
            ],
          }),
          "twice",
        )
        assert.include(yield* problemOf({ options: "--yolo" }), "asks you first")
        assert.deepStrictEqual(yield* all.get("codex", null), NO_AGENT_SETUP)
      }).pipe(Effect.provide(setups(home)))
    }),
  )
})

describe("launch options", () => {
  it("never change what asks, or what Humanity passes on itself", () => {
    for (const [provider, options] of [
      ["claude-code", "--dangerously-skip-permissions"],
      ["claude-code", "--permission-mode bypassPermissions"],
      ["claude-code", "--permission-mode=auto"],
      ["claude-code", "--allowedTools Bash"],
      ["claude-code", "--allowed-tools Bash"],
      ["claude-code", "--settings x.json"],
      ["claude-code", "--setting-sources project"],
      ["claude-code", "--plugin-dir ."],
      ["claude-code", `"--dangerously"-skip-permissions`],
      ["claude-code", "--resume abc"],
      // What the SDK could only pass on wrongly.
      ["claude-code", "-d"],
      ["claude-code", "--debug api --debug hooks"],
      ["claude-code", "--append-system-prompt be brief"],
      ["codex", "-a never"],
      ["codex", "-anever"],
      ["codex", "-s danger-full-access"],
      ["codex", "-c approval_policy=never"],
      ["codex", `-c 'sandbox_mode="danger-full-access"'`],
      ["codex", "-capproval_policy=never"],
      ["codex", "--dangerously-bypass-approvals-and-sandbox"],
      ["kiro", "--trust-all-tools"],
      ["kiro", "-a"],
      ["antigravity", "--yolo"],
      ["antigravity", "-y"],
      ["codex", "exec"],
    ] as const) {
      assert.isDefined(launchOptionsProblem(provider, options), `${provider} ${options}`)
    }
  })

  it("take the rest", () => {
    for (const [provider, options] of [
      ["claude-code", ""],
      ["claude-code", "--add-dir ../shared --debug"],
      ["claude-code", "--add-dir ../a ../b --add-dir ../c"],
      ["claude-code", "--append-system-prompt 'be brief'"],
      [
        "codex",
        "-c model_provider=local -c 'model_providers.local.base_url=\"http://localhost:1\"'",
      ],
      // It runs only in Auto mode, whatever it is told.
      ["acp", "--yolo"],
    ] as const) {
      assert.isUndefined(launchOptionsProblem(provider, options), `${provider} ${options}`)
    }
  })
})
