import { assert, describe, it, vi } from "@effect/vitest"
import {
  DEFAULT_WORKFLOW_PREFERENCES,
  MANUAL_SOURCE,
  MEMORY_NONE_LEFT,
  type MemoryDraft,
  ProjectId,
} from "@humanity/contracts"
import { Effect, Layer, Ref } from "effect"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { FakeAgentLog } from "../src/agent/AgentRunnerFake.ts"
import { Kiro } from "../src/kiro/Kiro.ts"
import { MemoryService } from "../src/services/MemoryService.ts"
import { PreferencesService } from "../src/services/PreferencesService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { tempRepo } from "./helpers.ts"
import { addProject, eventually, services, setup, waitForStatus } from "./sessionHelpers.ts"

// Real Git work: slow on Windows.
vi.setConfig({ testTimeout: 60_000 })

const kiro = Kiro.layerTest({
  probe: () =>
    Effect.succeed({ cliVersion: "3.0.0", kiroHome: "/home/me/.kiro", signedIn: true, models: [] }),
})

const turn = (memory: boolean) =>
  PreferencesService.use((preferences) =>
    preferences.setWorkflow({ ...DEFAULT_WORKFLOW_PREFERENCES, memory }),
  )

const layer = (home: string) =>
  Layer.effectDiscard(turn(true)).pipe(
    Layer.provideMerge(
      services(home, () => [{ text: "ok" }], undefined, undefined, undefined, kiro),
    ),
  )

const draft = (projectId: string | null, statement: string): MemoryDraft => ({
  projectId: projectId === null ? null : ProjectId.make(projectId),
  category: "convention",
  statement,
  rationale: "",
  pinned: false,
  providers: null,
  source: MANUAL_SOURCE,
})

const lastSent = Effect.flatMap(FakeAgentLog, (log) =>
  Effect.map(Ref.get(log.sent), (sent) => sent.at(-1)?.text ?? ""),
)

const RULE = "Use npm for this project"

describe("project memory", () => {
  it.live("is withdrawn when it is turned off, and comes back with what was saved", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const memories = yield* MemoryService
        const project = yield* addProject(repo)
        yield* memories.save(draft(project.id, RULE))
        const thread = yield* sessions.create({ projectId: project.id, prompt: "Hello" })
        yield* waitForStatus(thread.id, "idle")
        assert.include(yield* lastSent, RULE)

        yield* turn(false)
        yield* sessions.sendMessage(thread.id, "No, always use tabs in this project")
        yield* waitForStatus(thread.id, "idle")
        assert.include(yield* lastSent, MEMORY_NONE_LEFT)
        const fresh = yield* sessions.create({ projectId: project.id, prompt: "Hello" })
        yield* waitForStatus(fresh.id, "idle")
        assert.notInclude(yield* lastSent, "humanity-memory")
        assert.lengthOf((yield* memories.list(project.id)).memories, 1)

        yield* turn(true)
        yield* sessions.sendMessage(thread.id, "Go on")
        yield* waitForStatus(thread.id, "idle")
        assert.include(yield* lastSent, RULE)
      }).pipe(Effect.provide(layer(home)))
    }),
  )

  it.live("takes what an agent suggests as a suggestion only, and once", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const memories = yield* MemoryService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({ projectId: project.id, prompt: "Hello" })
        yield* waitForStatus(thread.id, "idle")
        const suggest = (statement: string) =>
          memories.suggest(thread, { kind: "rule", statement, why: null })
        const refused = (statement: string) =>
          Effect.map(Effect.flip(suggest(statement)), (error) => error.message)

        const suggested = yield* suggest(RULE)
        assert.strictEqual(suggested.state, "suggested")
        assert.strictEqual(suggested.source.kind, "agent")
        yield* sessions.sendMessage(thread.id, "Go on")
        yield* waitForStatus(thread.id, "idle")
        assert.notInclude(yield* lastSent, RULE)

        assert.include(yield* refused(RULE), "already")
        yield* memories.remove(suggested.id)
        assert.include(yield* refused(RULE), "did not want")
        assert.include(yield* refused("The key is sk-ant-api03-" + "a1B2".repeat(24)), "secret")
        yield* turn(false)
        assert.include(yield* refused("Use tabs in this project"), "off")
        assert.lengthOf((yield* memories.list(project.id)).memories, 0)
      }).pipe(Effect.provide(layer(home)))
    }),
  )

  it.live("reaches another provider of the same project, no other project, until removed", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const otherRepo = yield* tempRepo()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const memories = yield* MemoryService
        const project = yield* addProject(repo)
        const other = yield* addProject(otherRepo)
        const saved = yield* memories.save(draft(project.id, RULE))

        const thread = yield* sessions.create({
          projectId: project.id,
          provider: "kiro",
          prompt: "Add a dependency",
        })
        yield* eventually(
          "the first message",
          Effect.map(lastSent, (text) => (text.includes(RULE) ? text : undefined)),
        )
        const [delivery] = yield* memories.deliveries(thread.id)
        assert.include(delivery?.text ?? "", RULE)
        assert.strictEqual(delivery?.provider, "kiro")

        const own = yield* sessions.create({ projectId: project.id, prompt: "Hello" })
        yield* waitForStatus(own.id, "idle")
        assert.include(yield* lastSent, RULE)
        // The agent has it already, so it is not said again.
        yield* sessions.sendMessage(own.id, "Go on")
        yield* waitForStatus(own.id, "idle")
        assert.notInclude(yield* lastSent, RULE)

        const elsewhere = yield* sessions.create({ projectId: other.id, prompt: "Hello" })
        yield* waitForStatus(elsewhere.id, "idle")
        assert.notInclude(yield* lastSent, RULE)

        const without = yield* sessions.create({
          projectId: project.id,
          prompt: "Hello",
          excludedMemories: [saved.id],
        })
        yield* waitForStatus(without.id, "idle")
        assert.notInclude(yield* lastSent, RULE)

        yield* memories.remove(saved.id)
        yield* sessions.sendMessage(own.id, "And now?")
        yield* waitForStatus(own.id, "idle")
        assert.notInclude(yield* lastSent, RULE)
        assert.lengthOf(yield* memories.deliveries(own.id), 2)
        const later = yield* sessions.create({ projectId: project.id, prompt: "Hello again" })
        yield* waitForStatus(later.id, "idle")
        assert.lengthOf(yield* memories.deliveries(later.id), 0)
      }).pipe(Effect.provide(layer(home)))
    }),
  )

  it.live("suggests what a correction says and sends nothing unapproved", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const memories = yield* MemoryService
        const project = yield* addProject(repo)
        const kept = yield* memories.save(draft(project.id, "Always use npm to install packages"))
        const thread = yield* sessions.create({ projectId: project.id, prompt: "Install it" })
        yield* waitForStatus(thread.id, "idle")
        yield* sessions.sendMessage(thread.id, "Never use npm to install packages")
        yield* waitForStatus(thread.id, "idle")
        const { memories: listed, conflicts } = yield* memories.list(project.id)
        const suggested = listed.find((each) => each.state === "suggested")
        assert.strictEqual(suggested?.source.kind, "correction")
        assert.isAbove(conflicts.length, 0)

        const next = yield* sessions.create({ projectId: project.id, prompt: "Hi" })
        yield* waitForStatus(next.id, "idle")
        const sent = yield* lastSent
        assert.include(sent, kept.statement)
        assert.notInclude(sent, "Never use npm")
        yield* memories.remove(suggested?.id ?? "")
        assert.lengthOf((yield* memories.list(project.id)).conflicts, 0)
      }).pipe(Effect.provide(layer(home)))
    }),
  )

  it.live("exports what was reviewed, inside the project, and imports it as unapproved", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ "docs/README.md": "# Docs\n" })
      yield* Effect.gen(function* () {
        const memories = yield* MemoryService
        const project = yield* addProject(repo)
        yield* memories.save(draft(project.id, RULE))
        const secret = yield* Effect.flip(
          memories.save(draft(project.id, `Token ghp_${"a1B2".repeat(9)}`)),
        )
        assert.strictEqual(secret._tag, "MemoryUnavailable")

        const preview = yield* memories.exportPreview(project.id, "docs/memory.md")
        assert.isFalse(preview.exists)
        assert.include(preview.after, RULE)
        assert.isFalse(existsSync(join(repo, "docs/memory.md")))
        yield* Effect.flip(memories.exportPreview(project.id, "missing/memory.md"))
        const wanted = { projectId: project.id, path: "docs/memory.md" }
        yield* memories.exportTo({ ...wanted, before: preview.before, after: preview.after })
        assert.include(readFileSync(join(repo, "docs/memory.md"), "utf8"), RULE)

        // The file changed after the preview, so the human's edit is not written over.
        writeFileSync(join(repo, "docs/memory.md"), "mine\n")
        yield* Effect.flip(memories.exportTo({ ...wanted, before: preview.after, after: "x" }))
        assert.strictEqual(readFileSync(join(repo, "docs/memory.md"), "utf8"), "mine\n")
        yield* Effect.flip(memories.exportPreview(project.id, "../outside.md"))
        yield* Effect.flip(memories.exportPreview(project.id, ".claude/memory.md"))

        writeFileSync(
          join(repo, "docs/memory.md"),
          "# Project memory\n\n## Conventions\n\n- Run the linter first\n",
        )
        const added = yield* memories.importFrom(project.id, "docs/memory.md")
        assert.strictEqual(added.added, 1)
        const imported = (yield* memories.list(project.id)).memories.find((each) =>
          each.statement.includes("linter"),
        )
        assert.strictEqual(imported?.state, "suggested")
        const { entries } = yield* memories.selection({
          projectId: project.id,
          provider: "claude-code",
        })
        assert.isFalse(entries.some((entry) => entry.memory.id === imported?.id))
      }).pipe(Effect.provide(layer(home)))
    }),
  )

  it.live("keeps architecture decisions and what replaced them", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const memories = yield* MemoryService
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const base = {
          projectId: project.id,
          rationale: "Fewer moving parts",
          decidedAt: "2026-01-01T00:00:00.000Z",
          memoryId: null,
          source: MANUAL_SOURCE,
        }
        const old = yield* memories.saveDecision({ ...base, title: "Use Redis" })
        const next = yield* memories.saveDecision({
          ...base,
          title: "Use SQLite",
          supersedes: old.id,
        })
        const found = yield* memories.decisions(project.id)
        assert.strictEqual(found.find((each) => each.id === old.id)?.supersededBy, next.id)
        const thread = yield* sessions.create({ projectId: project.id })
        assert.strictEqual(thread.autonomy, "auto")
        assert.lengthOf(yield* memories.deliveries(thread.id), 0)
      }).pipe(Effect.provide(layer(home)))
    }),
  )
})
