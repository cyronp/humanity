import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { type AddedAgentSource, NO_AGENT_SETUP, splitWords } from "@humanity/contracts"
import { Effect, Fiber, Layer } from "effect"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { applyAgentSetups, setupKey } from "../src/agent/agentSetup.ts"
import { AddedAgents, modelsOffered } from "../src/acp/AddedAgents.ts"
import {
  builtInHere,
  commandShown,
  decodePublicList,
  platformKey,
  problemHere,
  PUBLIC_LIST_URL,
} from "../src/acp/publicList.ts"
import { ServerConfig } from "../src/ServerConfig.ts"
import { tempDir } from "./helpers.ts"

const FIXTURE = fileURLToPath(new URL("fixtures/added-agent.mjs", import.meta.url))
const quoted = (words: ReadonlyArray<string>) => words.map((word) => `"${word}"`).join(" ")
const typed = (name: string, ...flags: ReadonlyArray<string>): AddedAgentSource => ({
  _tag: "Command",
  name,
  command: quoted([process.execPath, FIXTURE, ...flags]),
})

const script = `#!${process.execPath}\n${readFileSync(FIXTURE, "utf8")}`
const sha256 = createHash("sha256").update(script).digest("hex")
const ARCHIVE = "https://agents.test/tool.mjs"

const listWith = (version: string, hash: string = sha256) =>
  JSON.stringify({
    version: "1.0.0",
    agents: [
      {
        id: "tool",
        name: "Tool",
        version,
        description: "A tool",
        distribution: {
          binary: { [platformKey()]: { archive: ARCHIVE, cmd: "./tool.mjs", sha256: hash } },
        },
      },
      { id: "../up", name: "Bad", version: "1", description: "", distribution: {} },
    ],
  })

const serving =
  (list: () => string): typeof fetch =>
  (input) =>
    Promise.resolve(
      String(input) === PUBLIC_LIST_URL
        ? new Response(list())
        : String(input) === ARCHIVE
          ? new Response(script)
          : new Response("no", { status: 404 }),
    )

const added = (home: string, list: () => string = () => listWith("1.0.0")) =>
  AddedAgents.layerWith({ fetch: serving(list) }).pipe(
    Layer.provideMerge(ServerConfig.layer({ home, port: 0 })),
    Layer.provideMerge(NodeServices.layer),
  )

describe("AddedAgents", () => {
  it.live("adds an agent by its command, with the models it offers, and keeps it", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      yield* Effect.gen(function* () {
        const agents = yield* AddedAgents
        const one = yield* agents.add(typed("My Agent"))
        assert.strictEqual(one.id, "my-agent")
        assert.strictEqual(one.connection._tag, "Connected")
        const [state] = yield* agents.states({ refresh: false })
        assert.deepStrictEqual(
          state?.status.models.map((model) => model.value),
          ["my-agent", "my-agent/fast", "my-agent/deep"],
        )
        const twice = yield* Effect.flip(agents.add(typed("my agent")))
        assert.include(twice.reason, "already")
      }).pipe(Effect.provide(added(home)))

      const file = join(home, "agents.json")
      if (process.platform !== "win32") assert.strictEqual(statSync(file).mode & 0o777, 0o600)
      yield* Effect.gen(function* () {
        const agents = yield* AddedAgents
        assert.deepStrictEqual(yield* agents.ids, ["my-agent"])
        yield* agents.remove("my-agent")
        assert.deepStrictEqual(yield* agents.ids, [])
      }).pipe(Effect.provide(added(home)))
      assert.deepStrictEqual(JSON.parse(readFileSync(file, "utf8")), [])
    }),
  )

  it.live("adds one that is not signed in or set up yet, and says so", () =>
    Effect.gen(function* () {
      const agents = yield* AddedAgents
      const one = yield* agents.add(typed("Out", "--signed-out"))
      assert.strictEqual(one.connection._tag, "SignedOut")
      const other = yield* agents.add(typed("Bare", "--not-set-up"))
      assert.deepInclude(other.connection, { _tag: "Unavailable" })
      assert.include(JSON.stringify(other.connection), "No model provider is set.")
    }).pipe(Effect.provide(Layer.unwrap(Effect.map(tempDir(), (home) => added(home))))),
  )

  it.live("signs in the way the agent offers: by itself, or with its command in a terminal", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      const key = join(home, "key")
      yield* Effect.gen(function* () {
        applyAgentSetups({
          [setupKey("acp", "out")]: {
            ...NO_AGENT_SETUP,
            variables: [{ name: "ADDED_KEY_FILE", value: key }],
          },
        })
        const agents = yield* AddedAgents
        const one = yield* agents.add(typed("Out", "--signed-out"))
        assert.deepStrictEqual(
          one.signIns.map(({ id }) => id),
          ["web", "never", "shell"],
        )
        const command = yield* agents.signIn("out", "shell")
        assert.deepStrictEqual(command?.args.slice(-2), ["--signed-out", "login"])
        assert.deepInclude(command?.env, { A: "1", ADDED_KEY_FILE: key })

        const waiting = yield* Effect.forkChild(Effect.flip(agents.signIn("out", "never")))
        yield* Effect.sleep("300 millis")
        yield* agents.stopSignIn("out")
        assert.include((yield* Fiber.join(waiting)).reason, "stopped")
        assert.include((yield* Effect.flip(agents.signIn("out", "key"))).reason, "again")

        assert.isUndefined(yield* agents.signIn("out", "web"))
        const [now] = yield* agents.list({ refresh: false })
        assert.strictEqual(now?.connection._tag, "Connected")
        assert.deepStrictEqual(now?.signIns, [])
      }).pipe(Effect.provide(added(home)), Effect.ensuring(Effect.sync(() => applyAgentSetups({}))))
    }),
  )

  it.live("adds nothing that is not there or does not speak ACP", () =>
    Effect.gen(function* () {
      const agents = yield* AddedAgents
      yield* Effect.flip(
        agents.add({ _tag: "Command", name: "None", command: "no-such-agent-here acp" }),
      )
      yield* Effect.flip(
        agents.add({
          _tag: "Command",
          name: "Other",
          command: quoted([process.execPath, "--version"]),
        }),
      )
      assert.deepStrictEqual(yield* agents.ids, [])
    }).pipe(Effect.provide(Layer.unwrap(Effect.map(tempDir(), (home) => added(home))))),
  )

  it.live.skipIf(process.platform === "win32")(
    "installs one from the list, and updates it when the human says so",
    () =>
      Effect.gen(function* () {
        const home = yield* tempDir()
        let list = listWith("1.0.0")
        yield* Effect.gen(function* () {
          const agents = yield* AddedAgents
          assert.deepStrictEqual(
            (yield* agents.listed).map(({ id, problem }) => [id, problem]),
            [["tool", null]],
          )
          const one = yield* agents.add({ _tag: "Listed", id: "tool" })
          assert.strictEqual(one.version, "1.0.0")
          assert.strictEqual(one.connection._tag, "Connected")
          assert.isTrue(existsSync(join(home, "agents", "tool", "1.0.0", "tool.mjs")))
          assert.strictEqual((yield* agents.listed)[0]?.problem, "Added")
        }).pipe(Effect.provide(added(home, () => list)))

        list = listWith("1.1.0")
        yield* Effect.gen(function* () {
          const agents = yield* AddedAgents
          assert.strictEqual((yield* agents.list({ refresh: false }))[0]?.newer, "1.1.0")
          assert.strictEqual((yield* agents.update("tool")).version, "1.1.0")
          assert.isTrue(existsSync(join(home, "agents", "tool", "1.0.0")))
        }).pipe(Effect.provide(added(home, () => list)))

        yield* Effect.provide(
          AddedAgents.use(() => Effect.void),
          added(home, () => list),
        )
        assert.isFalse(existsSync(join(home, "agents", "tool", "1.0.0")))
        assert.isTrue(existsSync(join(home, "agents", "tool", "1.1.0")))
      }),
  )

  it.live("keeps no download that is not the file the list names", () =>
    Effect.gen(function* () {
      const home = yield* tempDir()
      const problem = yield* AddedAgents.use((agents) =>
        Effect.flip(agents.add({ _tag: "Listed", id: "tool" })),
      ).pipe(Effect.provide(added(home, () => listWith("1.0.0", "0".repeat(64)))))
      assert.include(problem.reason, "not the file the list names")
      assert.isFalse(existsSync(join(home, "agents", "tool", "1.0.0")))
    }),
  )
})

describe("the public list", () => {
  const entry = (distribution: unknown, more: object = {}) => ({
    id: "one",
    name: "One",
    version: "1.0.0",
    description: "",
    distribution,
    ...more,
  })
  const read = (...agents: ReadonlyArray<unknown>) => decodePublicList(JSON.stringify({ agents }))

  it("skips an entry it can't trust to install, and keeps the rest", () => {
    const good = entry({ npx: { package: "@scope/one@1.2.3", args: ["acp"] } })
    assert.deepStrictEqual(
      read(
        good,
        entry({ npx: { package: "one" } }),
        entry({ npx: { package: "one@latest" } }),
        entry({ npx: { package: "--registry=https://x.test@1.0.0" } }),
        entry({ npx: { package: "one@1.0.0" } }, { version: "../.." }),
        entry({ binary: { "linux-x86_64": { archive: "http://x.test/a.zip", cmd: "a" } } }),
        "nothing",
      ).map((agent) => agent.distribution.npx?.package),
      ["@scope/one@1.2.3"],
    )
    assert.throws(() => decodePublicList("<html>"))
  })

  it("says what is not made for this computer, and leaves out what Humanity has", () => {
    const [agent] = read(
      entry({ binary: { "windows-aarch64": { archive: "https://x.test/a.zip", cmd: "a.exe" } } }),
    )
    assert.isDefined(agent)
    assert.isNotNull(problemHere(agent, "linux-x86_64"))
    assert.isNull(problemHere(agent, platformKey("win32", "arm64")))
    assert.isTrue(builtInHere("codex-acp"))
    assert.isFalse(builtInHere("goose"))
  })

  it("parts a command into words without a shell", () => {
    assert.deepStrictEqual(splitWords(`"C:\\My Tools\\a.exe" acp --name='x y' $(whoami); ls`), [
      "C:\\My Tools\\a.exe",
      "acp",
      "--name=x y",
      "$(whoami);",
      "ls",
    ])
    assert.strictEqual(commandShown("/a b/c", ["acp"]), `"/a b/c" acp`)
  })

  it("reads the models of an agent that reports them the older way", () => {
    assert.deepStrictEqual(
      modelsOffered(
        { id: "one", name: "One" },
        { sessionId: "s", models: { availableModels: [{ modelId: "m", name: "M" }] } },
      ).map(({ value, displayName }) => [value, displayName]),
      [
        ["one", "One"],
        ["one/m", "One · M"],
      ],
    )
  })
})
