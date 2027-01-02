import { assert, describe, it } from "@effect/vitest"
import { type Approval, DEFAULT_TOOLS_PREFERENCES, type PresetDraft } from "@humanity/contracts"
import { Effect, Ref } from "effect"
import { ApprovalService } from "../src/services/ApprovalService.ts"
import { FakeAgentLog, type FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { ExtensionsService } from "../src/services/ExtensionsService.ts"
import { PreferencesService } from "../src/services/PreferencesService.ts"
import { PresetService } from "../src/services/PresetService.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import {
  addProject,
  contents,
  eventually,
  services,
  setup,
  waitForStatus,
} from "./sessionHelpers.ts"

const roblox: PresetDraft = {
  name: "Roblox",
  icon: "gamepad",
  description: "Luau games",
  skills: [
    { name: "luau", use: "first" },
    { name: "rojo", use: "optional" },
    { name: "gone", use: "first" },
  ],
  mcpServers: ["studio"],
  instructions: "Keep server code on the server.",
}

const files = {
  "README.md": "# game\n",
  ".agents/skills/luau/SKILL.md":
    "---\nname: luau\ndescription: Writes Luau.\n---\nTHE LUAU SKILL BODY\n",
  ".agents/skills/rojo/SKILL.md": "---\nname: rojo\ndescription: Syncs files.\n---\nRojo body\n",
}

const addStudio = (enabled: boolean) =>
  Effect.gen(function* () {
    const extensions = yield* ExtensionsService
    yield* extensions.saveMcpServer(null, "studio", {
      _tag: "stdio",
      command: "studio-mcp",
      args: [],
      env: [],
    })
    yield* extensions.setMcpServerEnabled("studio", enabled)
  })

const runs = Effect.flatMap(FakeAgentLog, (log) => Ref.get(log.runs))

const pending = (sessionId: string) =>
  eventually(
    "the question",
    Effect.map(
      contents(sessionId),
      ({ approvals }) =>
        approvals.find(
          (each): each is Extract<Approval, { _tag: "confirmation" }> =>
            each._tag === "confirmation" && each.confirmation.status === "pending",
        )?.confirmation,
    ),
  )

const quiet: FakeScript = () => [{ text: "ok" }]

describe("presets", () => {
  it.live("are saved under one name each, and never with a key", () =>
    Effect.gen(function* () {
      const { home } = yield* setup()
      yield* Effect.gen(function* () {
        const presets = yield* PresetService
        const saved = yield* presets.save(roblox)
        assert.deepStrictEqual(yield* presets.list, [saved])
        const twice = yield* Effect.flip(presets.save({ ...roblox, name: "ROBLOX" }))
        assert.include(twice.message, "already exists")
        const renamed = yield* presets.save({ ...roblox, id: saved.id, name: "roblox" })
        assert.strictEqual(renamed.id, saved.id)
        const key = `ghp_${"a1B2".repeat(9)}`
        const leaky = yield* Effect.flip(
          presets.save({ ...roblox, name: "Leaky", instructions: `Use ${key}` }),
        )
        assert.include(leaky.message, "key or token")
        yield* presets.remove(saved.id)
        const gone = yield* Effect.flip(presets.save({ ...roblox, id: saved.id }))
        assert.strictEqual(gone._tag, "PresetNotFound")
      }).pipe(Effect.provide(services(home, quiet)))
    }),
  )

  it.live("tell the agent which skills to read by name, and start the preset's servers", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup(files)
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const presets = yield* PresetService
        const project = yield* addProject(repo)
        yield* addStudio(false)
        const preset = yield* presets.save(roblox)
        const thread = yield* sessions.create({
          projectId: project.id,
          prompt: "make a door",
          presetId: preset.id,
        })
        yield* waitForStatus(thread.id, "idle")
        assert.deepStrictEqual(thread.preset, {
          id: preset.id,
          name: "Roblox",
          icon: "gamepad",
        })
        const [run] = yield* runs
        assert.include(
          run?.workspace,
          "before you start, unless you already did in this thread: luau.",
        )
        assert.include(run?.workspace, "only when the task needs them: rojo.")
        assert.include(run?.workspace, "Keep server code on the server.")
        assert.notInclude(run?.workspace, "THE LUAU SKILL BODY")
        assert.notInclude(run?.workspace, "gone")
        assert.property(run?.extensions.mcpServers, "studio")

        const plain = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(plain.id, "idle")
        const other = (yield* runs).at(-1)
        assert.notInclude(other?.workspace, "humanity-preset")
        assert.notProperty(other?.extensions.mcpServers, "studio")
      }).pipe(Effect.provide(services(home, quiet)))
    }),
  )

  it.live("come from the project unless the thread says otherwise, and stay as they were", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup(files)
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const presets = yield* PresetService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        const preset = yield* presets.save(roblox)
        yield* projects.setSettings(project.id, {
          ...project.settings,
          defaultPresetId: preset.id,
        })
        const usual = yield* sessions.create({ projectId: project.id })
        assert.strictEqual(usual.preset?.name, "Roblox")
        const without = yield* sessions.create({ projectId: project.id, presetId: null })
        assert.isNull(without.preset)

        yield* presets.save({ ...roblox, id: preset.id, name: "Games", instructions: "New rule." })
        yield* sessions.sendMessage(usual.id, "go")
        yield* waitForStatus(usual.id, "idle")
        const run = (yield* runs).at(-1)
        assert.include(run?.workspace, "Keep server code on the server.")
        assert.notInclude(run?.workspace, "New rule.")

        const forked = yield* sessions.fork(usual.id, undefined)
        assert.strictEqual(forked.preset?.name, "Roblox")
        yield* sessions.sendMessage(forked.id, "go on")
        yield* waitForStatus(forked.id, "idle")
        assert.include((yield* runs).at(-1)?.workspace, "Keep server code on the server.")
        assert.isNull((yield* sessions.sideChat(usual.id, "why?")).preset)

        yield* presets.remove(preset.id)
        assert.isNull((yield* sessions.create({ projectId: project.id })).preset)
        const missing = yield* Effect.flip(
          sessions.create({ projectId: project.id, presetId: preset.id }),
        )
        assert.strictEqual(missing._tag, "PresetNotFound")
      }).pipe(Effect.provide(services(home, quiet)))
    }),
  )

  it.live("keep their skills within reach while the Skills tool is off", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup(files)
      const script: FakeScript = () => [
        { tool: "mcp__humanity__load_skill", input: { name: "luau" } },
        { text: "ok" },
      ]
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const preferences = yield* PreferencesService
        yield* preferences.setTools({ ...DEFAULT_TOOLS_PREFERENCES, skills: false })
        const preset = yield* (yield* PresetService).save(roblox)
        const resultOf = (presetId: string | null) =>
          Effect.gen(function* () {
            const thread = yield* sessions.create({
              projectId: project.id,
              prompt: "go",
              autonomy: "auto",
              presetId,
            })
            yield* waitForStatus(thread.id, "idle")
            return JSON.stringify(yield* contents(thread.id))
          })
        assert.include(yield* resultOf(preset.id), "THE LUAU SKILL BODY")
        assert.notInclude(yield* resultOf(null), "THE LUAU SKILL BODY")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  const openWith =
    (preset: string): FakeScript =>
    (prompt) =>
      prompt.includes("open it")
        ? [
            {
              tool: "mcp__humanity__open_thread",
              input: { prompt: "make a door", title: "Door", preset },
            },
            { text: "opened" },
          ]
        : [{ text: "done" }]

  it.live("an agent that names one asks before it starts a server that is off, in Auto mode", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup(files)
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const presets = yield* PresetService
        const approvals = yield* ApprovalService
        const project = yield* addProject(repo)
        yield* addStudio(false)
        yield* presets.save(roblox)
        const parent = yield* sessions.create({
          projectId: project.id,
          prompt: "open it",
          autonomy: "auto",
        })
        const asked = yield* pending(parent.id)
        assert.strictEqual(asked.toolName, "McpServerUpdate")
        assert.lengthOf(yield* sessions.list(project.id), 1)
        yield* approvals.decideConfirmation(asked.id, { decision: "deny" })
        yield* waitForStatus(parent.id, "idle")
        assert.lengthOf(yield* sessions.list(project.id), 1)

        yield* sessions.sendMessage(parent.id, "open it again")
        yield* approvals.decideConfirmation((yield* pending(parent.id)).id, { decision: "allow" })
        const door = yield* eventually(
          "the new thread",
          Effect.map(sessions.list(project.id), (all) => all.find((each) => each.title === "Door")),
        )
        assert.strictEqual(door.preset?.name, "Roblox")
      }).pipe(Effect.provide(services(home, openWith("roblox"))))
    }),
  )

  it.live("an agent that names one whose servers are on opens it without asking", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup(files)
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        yield* addStudio(true)
        yield* (yield* PresetService).save(roblox)
        yield* sessions.create({ projectId: project.id, prompt: "open it", autonomy: "auto" })
        const door = yield* eventually(
          "the new thread",
          Effect.map(sessions.list(project.id), (all) => all.find((each) => each.title === "Door")),
        )
        assert.strictEqual(door.preset?.name, "Roblox")
      }).pipe(Effect.provide(services(home, openWith("Roblox"))))
    }),
  )

  it.live("an unknown name opens nothing", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup(files)
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        yield* (yield* PresetService).save(roblox)
        const parent = yield* sessions.create({ projectId: project.id, prompt: "open it" })
        yield* waitForStatus(parent.id, "idle")
        assert.lengthOf(yield* sessions.list(project.id), 1)
      }).pipe(Effect.provide(services(home, openWith("Unity"))))
    }),
  )

  it.live("an agent creates one only once the human allows it, outside Auto mode", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup(files)
      const script: FakeScript = () => [
        {
          tool: "mcp__humanity__preset_update",
          input: {
            action: "create",
            name: "Luau",
            skills: [{ name: "luau", use: "first" }],
            instructions: "Test in Studio.",
          },
        },
        { text: "done" },
      ]
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const presets = yield* PresetService
        const approvals = yield* ApprovalService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({
          projectId: project.id,
          prompt: "save it",
          autonomy: "accept_edits",
        })
        const asked = yield* pending(thread.id)
        assert.strictEqual(asked.toolName, "PresetUpdate")
        assert.lengthOf(yield* presets.list, 0)
        yield* approvals.decideConfirmation(asked.id, { decision: "allow" })
        yield* waitForStatus(thread.id, "idle")
        assert.deepStrictEqual(
          (yield* presets.list).map(({ name, skills }) => ({ name, skills })),
          [{ name: "Luau", skills: [{ name: "luau", use: "first" }] }],
        )
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("an agent in Auto mode creates one without asking", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup(files)
      const script: FakeScript = () => [
        {
          tool: "mcp__humanity__preset_update",
          input: {
            action: "create",
            name: "Luau",
            skills: [{ name: "luau", use: "first" }],
            instructions: "Test in Studio.",
          },
        },
        { text: "done" },
      ]
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const presets = yield* PresetService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({
          projectId: project.id,
          prompt: "save it",
          autonomy: "auto",
        })
        yield* waitForStatus(thread.id, "idle")
        assert.deepStrictEqual(
          (yield* presets.list).map(({ name, skills }) => ({ name, skills })),
          [{ name: "Luau", skills: [{ name: "luau", use: "first" }] }],
        )
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})
