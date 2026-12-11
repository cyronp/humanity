import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, Ref } from "effect"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { FakeAgentLog, type FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { PreferencesService } from "../src/services/PreferencesService.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { exportSettings, importSettings } from "../src/services/settingsBundle.ts"
import { backUp, backupState, setPendingRestore } from "../src/services/backups.ts"
import { ServerConfig } from "../src/ServerConfig.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { addProject, services, setup, waitForStatus } from "./sessionHelpers.ts"

const script: FakeScript = () => [{ text: "Done." }]

describe("organizing threads", () => {
  it.live("pins and archives a thread, and a new message brings it back", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")

        const pinned = yield* sessions.setPinned(session.id, true)
        assert.isString(pinned.pinnedAt)
        const archived = yield* sessions.setArchived(session.id, true)
        assert.isString(archived.archivedAt)
        assert.isNull(archived.pinnedAt, "archiving unpins")

        yield* sessions.sendMessage(session.id, "again")
        yield* waitForStatus(session.id, "idle")
        const [back] = (yield* sessions.list(project.id)).filter((each) => each.id === session.id)
        assert.isNull(back?.archivedAt ?? null, "a new message unarchives")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("keeps notes the agent never sees", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")
        assert.deepStrictEqual(yield* sessions.notes(session.id), { text: "", updatedAt: null })
        const saved = yield* sessions.setNotes(session.id, "- check the migration")
        assert.strictEqual(saved.text, "- check the migration")
        assert.strictEqual((yield* sessions.notes(session.id)).text, "- check the migration")
        yield* sessions.setNotes(session.id, "")
        assert.deepStrictEqual(yield* sessions.notes(session.id), { text: "", updatedAt: null })
      }).pipe(Effect.provide(services(home, script)))
    }),
  )

  it.live("counts the time a thread worked and sat idle", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")
        yield* Effect.sleep("50 millis")
        const time = yield* sessions.timeSpent(session.id)
        assert.isAbove(time.workingMs + time.idleMs, 0)
        assert.isAtLeast(time.idleMs, 40)
        assert.strictEqual(time.waitingMs, 0)

        const report = yield* sessions.usageReport({
          from: new Date(Date.now() - 60_000).toISOString(),
          to: new Date(Date.now() + 60_000).toISOString(),
          utcOffsetMinutes: 0,
        })
        assert.strictEqual(report.timeBySession?.[0]?.sessionId, session.id)
        assert.isAtLeast(report.time?.idleMs ?? 0, 40)
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})

describe("a project's environment", () => {
  it.live("is kept in a file of its own and given to the project's agents", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const log = yield* FakeAgentLog
        const project = yield* addProject(repo)
        assert.deepStrictEqual(yield* projects.environment(project.id), { variables: [] })

        const refused = yield* Effect.exit(
          projects.setEnvironment(project.id, {
            variables: [{ name: "CODEX_HOME", value: "/elsewhere" }],
          }),
        )
        assert.isTrue(Exit.isFailure(refused), "an account folder is not set here")

        yield* projects.setEnvironment(project.id, {
          variables: [
            { name: "DATABASE_URL", value: "postgres://localhost/dev" },
            { name: "GREETING", value: 'say "hi"\nthen go' },
          ],
        })
        const file = join(home, "env", `${project.id}.env`)
        assert.include(readFileSync(file, "utf8"), "DATABASE_URL=postgres://localhost/dev")
        assert.deepStrictEqual((yield* projects.environment(project.id)).variables, [
          { name: "DATABASE_URL", value: "postgres://localhost/dev" },
          { name: "GREETING", value: 'say "hi"\nthen go' },
        ])

        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")
        const [run] = yield* Ref.get(log.runs)
        assert.strictEqual(run?.environment?.["DATABASE_URL"], "postgres://localhost/dev")

        yield* projects.setEnvironment(project.id, { variables: [] })
        assert.isFalse(existsSync(file), "an empty environment leaves no file")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})

describe("settings export and import", () => {
  it.live("carries preferences and projects, and says what it skipped", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const preferences = yield* PreferencesService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        yield* projects.setSettings(project.id, {
          ...project.settings,
          checkScript: "npm test",
        })
        const terminal = yield* preferences.terminal
        yield* preferences.setTerminal({ ...terminal, fontSize: terminal.fontSize + 2 })
        const bundle = yield* exportSettings(preferences, projects)
        assert.strictEqual(bundle.projects[0]?.settings.checkScript, "npm test")

        yield* preferences.setTerminal(terminal)
        yield* projects.setSettings(project.id, { ...project.settings, checkScript: null })
        const report = yield* importSettings(
          {
            ...bundle,
            browser: {},
            projects: [
              ...bundle.projects,
              { ...bundle.projects[0]!, name: "gone", localPath: join(home, "nowhere") },
            ],
          },
          preferences,
          projects,
          (paths) => Effect.succeed(paths),
        )
        assert.strictEqual((yield* preferences.terminal).fontSize, terminal.fontSize + 2)
        assert.strictEqual((yield* projects.get(project.id)).settings.checkScript, "npm test")
        assert.deepStrictEqual(report.projectsUpdated, [project.name])
        assert.strictEqual(report.skipped.length, 1)
        assert.include(report.skipped[0]?.what ?? "", "gone")
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})

describe("backups", () => {
  it.live("backs up the database and restores it on the next start", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      const other = yield* setup()
      const name = yield* Effect.gen(function* () {
        const config = yield* ServerConfig
        const projects = yield* ProjectService
        yield* addProject(repo)
        const state = yield* backUp(config)
        const [backup] = state.backups
        assert.isDefined(backup)
        yield* projects.addLocal(other.repo)
        assert.strictEqual((yield* projects.list).length, 2)
        const pending = yield* setPendingRestore(config, backup?.name ?? "")
        assert.strictEqual(pending.pendingRestore, backup?.name)
        const refused = yield* Effect.exit(setPendingRestore(config, "../../etc"))
        assert.isTrue(Exit.isFailure(refused))
        return backup?.name ?? ""
      }).pipe(Effect.provide(services(home, script)), Effect.scoped)

      yield* Effect.gen(function* () {
        const config = yield* ServerConfig
        const projects = yield* ProjectService
        assert.strictEqual((yield* projects.list).length, 1, "the backup's projects are back")
        const state = yield* backupState(config)
        assert.isNull(state.pendingRestore)
        assert.strictEqual(state.backups.length, 2, "the database before restoring is kept")
        assert.isTrue(state.backups.some((backup) => backup.name === name))
      }).pipe(Effect.provide(services(home, script)))
    }),
  )
})
