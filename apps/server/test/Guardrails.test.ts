import { assert, describe, it } from "@effect/vitest"
import {
  type Approval,
  NO_SPEND_CAPS,
  type PermissionRule,
  type Project,
  REPO_CONFIG_FILE,
} from "@humanity/contracts"
import { Effect } from "effect"
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { FakeScript } from "../src/agent/AgentRunnerFake.ts"
import { UsageRepo } from "../src/db/UsageRepo.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { copyIgnoredFiles, lifecycleEnv, portOffsetOf } from "../src/services/worktreeLifecycle.ts"
import { tempDir } from "./helpers.ts"
import {
  addProject,
  contents,
  eventually,
  services,
  setup,
  waitForStatus,
} from "./sessionHelpers.ts"

const echo: FakeScript = () => [
  { tool: "Bash", input: { command: "echo 1", description: "Print a number" }, output: "1" },
  { text: "Ran it." },
]

const withRules = (project: Project, permissionRules: ReadonlyArray<PermissionRule>) =>
  ProjectService.use((projects) =>
    projects.setSettings(project.id, { ...project.settings, permissionRules }),
  )

const rule = (action: PermissionRule["action"], pattern: string): PermissionRule => ({
  action,
  kind: "command",
  pattern,
})

describe("permission rules", () => {
  it.live("an allow rule runs a matching command in a thread that asks", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        yield* withRules(project, [rule("allow", "echo*")])
        const session = yield* sessions.create({
          projectId: project.id,
          prompt: "run it",
          autonomy: "ask",
        })
        yield* waitForStatus(session.id, "idle")
        const snapshot = yield* contents(session.id)
        assert.strictEqual(snapshot.toolCalls[0]?.status, "succeeded")
        assert.lengthOf(snapshot.approvals, 0)
      }).pipe(Effect.provide(services(home, echo)))
    }),
  )

  it.live("a deny rule stops a command even in Auto mode", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const project = yield* addProject(repo)
        yield* withRules(project, [rule("deny", "echo*"), rule("allow", "echo 1")])
        const session = yield* sessions.create({ projectId: project.id, prompt: "run it" })
        yield* waitForStatus(session.id, "idle")
        const snapshot = yield* contents(session.id)
        assert.strictEqual(snapshot.toolCalls[0]?.status, "denied")
      }).pipe(Effect.provide(services(home, echo)))
    }),
  )

  it.live("an ask rule asks in Auto mode, and a new allow rule goes behind the denials", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        yield* withRules(project, [rule("deny", "rm -rf*"), rule("ask", "echo*")])
        const session = yield* sessions.create({ projectId: project.id, prompt: "run it" })
        yield* eventually(
          "a pending confirmation",
          Effect.map(contents(session.id), (snapshot) =>
            snapshot.approvals.find(
              (approval: Approval) =>
                approval._tag === "confirmation" && approval.confirmation.status === "pending",
            ),
          ),
        )
        const updated = yield* projects.addPermissionRule(project.id, rule("allow", "echo*"))
        assert.deepStrictEqual(
          updated.settings.permissionRules.map((each) => each.action),
          ["deny", "allow", "ask"],
        )
      }).pipe(Effect.provide(services(home, echo)))
    }),
  )
})

describe("spend caps", () => {
  it.live("holds the next message once the thread's cap is reached, until it is raised", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const usage = yield* UsageRepo
        const project = yield* addProject(repo)
        const capped = yield* projects.setSettings(project.id, {
          ...project.settings,
          spendCaps: { ...NO_SPEND_CAPS, threadUsd: 2 },
        })
        const session = yield* sessions.create({ projectId: project.id, prompt: "hello" })
        yield* waitForStatus(session.id, "idle")
        yield* usage.recordTurn({
          id: "turn-1",
          sessionId: session.id,
          projectId: project.id,
          provider: "claude-code",
          accountId: null,
          model: null,
          usage: { inputTokens: 10, outputTokens: 10, cacheReadTokens: 0, cacheCreationTokens: 0 },
          costUsd: 2.5,
          durationMs: 1000,
          endedAt: new Date().toISOString(),
        })
        assert.deepStrictEqual(yield* sessions.budget(session.id), {
          scope: "thread",
          unit: "usd",
          spent: 2.5,
          cap: 2,
        })

        yield* sessions.sendMessage(session.id, "keep going")
        const held = yield* contents(session.id)
        assert.lengthOf(held.queued, 1)
        assert.isTrue(
          held.messages.some(
            (message) =>
              message.content._tag === "notice" &&
              message.content.text.startsWith("Paused before the next turn"),
          ),
        )

        const blocked = yield* Effect.flip(
          sessions.sendQueuedNow(session.id, held.queued[0]?.id ?? ""),
        )
        assert.strictEqual(blocked._tag, "BudgetReached")

        yield* projects.setSettings(project.id, {
          ...capped.settings,
          spendCaps: { ...NO_SPEND_CAPS, threadUsd: 5 },
        })
        const again = yield* contents(session.id)
        yield* sessions.sendQueuedNow(session.id, again.queued[0]?.id ?? "")
        yield* waitForStatus(session.id, "idle")
        assert.lengthOf((yield* contents(session.id)).queued, 0)
        assert.isNull(yield* sessions.budget(session.id))
      }).pipe(Effect.provide(services(home, () => [{ text: "ok" }])))
    }),
  )
})

describe(".humanity.json", () => {
  const config = {
    teardownScript: `node -e "require('fs').writeFileSync(process.env.HUMANITY_ROOT_PATH + '/teardown.txt', process.env.HUMANITY_SESSION_ID)"`,
    copyIgnoredFiles: [".env.local", "config/*.local.json"],
    sensitivePaths: ["vault/**"],
    branchPrefix: "team/",
  }

  it.live("uses the repo's settings only once trusted, and asks again after a change", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({ ".gitignore": ".env.local\nconfig/*.local.json\n" })
      writeFileSync(join(repo, REPO_CONFIG_FILE), JSON.stringify(config))
      writeFileSync(join(repo, ".env.local"), "API_URL=http://localhost\n")
      mkdirSync(join(repo, "config"))
      writeFileSync(join(repo, "config", "db.local.json"), "{}")

      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const projects = yield* ProjectService
        const project = yield* addProject(repo)

        const before = yield* projects.repoConfig(project.id)
        assert.isTrue(before.found)
        assert.isFalse(before.trusted)
        assert.include(before.effective.sensitivePaths, "vault/**")
        assert.isNull(before.effective.teardownScript)

        const stale = yield* Effect.flip(projects.trustRepoConfig(project.id, "not-the-hash"))
        assert.strictEqual(stale._tag, "RepoConfigChanged")
        const trusted = yield* projects.trustRepoConfig(project.id, before.hash)
        assert.strictEqual(trusted.effectiveSettings?.branchPrefix, "team/")

        const session = yield* sessions.create({
          projectId: project.id,
          prompt: "hello",
          worktreeBase: "HEAD",
        })
        yield* waitForStatus(session.id, "idle")
        const moved = yield* sessions.get(session.id)
        assert.isTrue(moved.branch?.startsWith("team/"))
        assert.strictEqual(
          readFileSync(join(moved.worktreePath, ".env.local"), "utf8"),
          "API_URL=http://localhost\n",
        )
        assert.isTrue(existsSync(join(moved.worktreePath, "config", "db.local.json")))

        yield* sessions.end(session.id, { removeWorktree: true })
        assert.strictEqual(readFileSync(join(repo, "teardown.txt"), "utf8"), session.id)

        writeFileSync(
          join(repo, REPO_CONFIG_FILE),
          JSON.stringify({ ...config, branchPrefix: "x/" }),
        )
        const after = yield* projects.repoConfig(project.id)
        assert.isFalse(after.trusted)
        assert.isTrue(after.changedSinceTrust)
        assert.strictEqual(after.effective.branchPrefix, "humanity/")
      }).pipe(Effect.provide(services(home, () => [{ text: "ok" }])))
    }),
  )

  it.effect("copies only plain files that stay inside the checkout, never over a file", () =>
    Effect.gen(function* () {
      const root = yield* tempDir("humanity-copy-root-")
      const worktree = yield* tempDir("humanity-copy-tree-")
      const outside = yield* tempDir("humanity-copy-outside-")
      writeFileSync(join(root, ".env.local"), "A=1")
      writeFileSync(join(worktree, ".env.test"), "keep")
      writeFileSync(join(root, ".env.test"), "replace")
      writeFileSync(join(outside, "secret"), "x")
      try {
        symlinkSync(join(outside, "secret"), join(root, ".env.link"))
      } catch {
        writeFileSync(join(root, ".env.link"), "plain")
      }
      const result = yield* copyIgnoredFiles(root, worktree, [".env.*", "../escape", ".git/config"])
      assert.include(result.copied, ".env.local")
      assert.notInclude(result.copied, ".env.test")
      assert.strictEqual(readFileSync(join(worktree, ".env.test"), "utf8"), "keep")
      assert.include(result.skipped, "../escape")
      assert.include(result.skipped, ".git/config")
      const env = lifecycleEnv({
        sessionId: "s-1",
        worktreePath: worktree,
        rootPath: root,
        branch: "team/s-1",
      })
      assert.strictEqual(env["HUMANITY_PORT_OFFSET"], String(portOffsetOf("s-1")))
      assert.strictEqual(env["HUMANITY_BRANCH"], "team/s-1")
    }),
  )
})
