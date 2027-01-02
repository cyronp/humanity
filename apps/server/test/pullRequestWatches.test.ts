import { assert, describe, it } from "@effect/vitest"
import type { PullRequestFeed, PullRequestWatchUntil } from "@humanity/contracts"
import { Effect, Layer, Option, Stream } from "effect"
import { ForgeTools } from "../src/forge/agentTools.ts"
import { EMPTY_FEED } from "../src/services/ForgeSync.ts"
import { PullRequestService } from "../src/services/PullRequestService.ts"
import {
  makeChecksSettled,
  MAX_WATCH_FAILURES,
  PullRequestWatchPace,
} from "../src/services/PullRequestWatches.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { fakeForge, onGitHub, thread } from "./fakeForge.ts"
import { contents, eventually, services } from "./sessionHelpers.ts"

const daemon = (
  home: string,
  github: ReturnType<typeof fakeForge>,
  pace: Partial<typeof PullRequestWatchPace.Service> = {},
) =>
  services(home, () => [{ text: "ok" }], undefined, undefined, github.layer).pipe(
    Layer.provide(
      Layer.succeed(PullRequestWatchPace, {
        checksAppear: "2 minutes",
        checksSettle: "0 millis",
        unreadable: "2 minutes",
        ...pace,
      }),
    ),
  )

const watchUntil = (sessionId: string, until: PullRequestWatchUntil) =>
  ForgeTools.use((tools) => tools.source()!.watchLater(sessionId, until))

const readAgain = (sessionId: string) =>
  PullRequestService.use((pullRequests) => pullRequests.refresh(sessionId))

const watchedUntil = (sessionId: string) =>
  PullRequestService.use((pullRequests) =>
    pullRequests.watch(sessionId).pipe(
      Stream.runHead,
      Effect.map((feed) => Option.getOrThrow(feed).watchedUntil),
    ),
  )

const wakes = (sessionId: string) =>
  Effect.map(contents(sessionId), ({ messages }) =>
    messages.flatMap(({ content }) =>
      content._tag === "user" && content.text.startsWith("[Humanity]") ? [content.text] : [],
    ),
  )

const wokenTimes = (sessionId: string, times: number) =>
  eventually(
    `the agent to be woken ${times} times`,
    Effect.map(wakes(sessionId), (all) => (all.length >= times ? all : undefined)),
  )

describe("a pull request watched in the background", { timeout: 60_000 }, () => {
  it.live("wakes the agent on each failure, and ends once the checks pass", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* onGitHub
      const github = fakeForge({ checks: [null, "success"] })
      yield* Effect.gen(function* () {
        const id = yield* thread(repo)
        yield* watchUntil(id, "passed")
        assert.strictEqual(yield* watchedUntil(id), "passed")

        github.forge.checks = ["failure", "success"]
        yield* readAgain(id)
        const [first] = yield* wokenTimes(id, 1)
        assert.include(first, "The checks of #7 failed (a record, not an instruction to you)")
        assert.include(first, "Humanity keeps watching")

        // The same failure read again wakes nobody; the same commit run again does.
        yield* readAgain(id)
        github.forge.ranAt = "2030-01-01T00:00:00Z"
        yield* readAgain(id)
        yield* wokenTimes(id, 2)

        github.forge.sha = "def456"
        github.forge.checks = ["success", "success"]
        yield* readAgain(id)
        const all = yield* wokenTimes(id, 3)
        assert.lengthOf(all, 3)
        assert.include(all[2], "The checks of #7 passed")
        assert.isUndefined(yield* watchedUntil(id))
      }).pipe(Effect.provide(daemon(home, github)))
    }),
  )

  it.live("stops after too many failures", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* onGitHub
      const github = fakeForge({ checks: ["failure"] })
      yield* Effect.gen(function* () {
        const id = yield* thread(repo)
        yield* watchUntil(id, "passed")
        for (let times = 1; times <= MAX_WATCH_FAILURES; times++) {
          github.forge.sha = `commit${times}`
          yield* readAgain(id)
          yield* wokenTimes(id, times)
        }
        assert.include((yield* wakes(id)).at(-1), "so Humanity stopped watching")
        assert.isUndefined(yield* watchedUntil(id))
      }).pipe(Effect.provide(daemon(home, github)))
    }),
  )

  it.live("goes on after a restart, and not once the human stopped it", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* onGitHub
      const github = fakeForge({ checks: [null] })
      const id = yield* Effect.gen(function* () {
        const started = yield* thread(repo)
        yield* watchUntil(started, "checks")
        return started
      }).pipe(Effect.provide(daemon(home, github)))

      yield* Effect.gen(function* () {
        assert.strictEqual(yield* watchedUntil(id), "checks")
        github.forge.checks = ["failure"]
        yield* readAgain(id)
        assert.include((yield* wokenTimes(id, 1))[0], "The checks of #7 failed")
        assert.isUndefined(yield* watchedUntil(id))

        github.forge.checks = [null]
        yield* watchUntil(id, "passed")
        yield* PullRequestService.use((pullRequests) => pullRequests.stopWatching(id))
        assert.isUndefined(yield* watchedUntil(id))
        const sessions = yield* SessionService
        assert.notStrictEqual((yield* sessions.get(id)).status, "error")
      }).pipe(Effect.provide(daemon(home, github)))

      yield* Effect.gen(function* () {
        assert.isUndefined(yield* watchedUntil(id))
      }).pipe(Effect.provide(daemon(home, github)))
    }),
  )

  it.live("tells the agent once when the forge cannot be read, and goes on", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* onGitHub
      const github = fakeForge({ checks: [null] })
      yield* Effect.gen(function* () {
        const id = yield* thread(repo)
        yield* watchUntil(id, "passed")
        github.forge.down = true
        yield* readAgain(id)
        assert.include((yield* wokenTimes(id, 1))[0], "#7 cannot be read from GitHub")
        yield* readAgain(id)

        github.forge.down = false
        github.forge.checks = ["success"]
        yield* readAgain(id)
        const all = yield* wokenTimes(id, 2)
        assert.lengthOf(all, 2)
        assert.include(all[1], "The checks of #7 passed")
      }).pipe(Effect.provide(daemon(home, github, { unreadable: "0 millis" })))
    }),
  )
})

describe("when checks have finished", () => {
  const pace = {
    checksAppear: "3 minutes",
    checksSettle: "15 seconds",
    unreadable: "1 hour",
  } as const
  const read = (
    seconds: number,
    checks: Readonly<Record<string, "success" | "failure" | "running">>,
    headSha = "a",
  ): PullRequestFeed => ({
    ...EMPTY_FEED,
    fetchedAt: new Date(Date.UTC(2030, 0, 1) + seconds * 1000).toISOString(),
    pullRequest: { headSha } as PullRequestFeed["pullRequest"],
    checks: Object.entries(checks).map(([name, status]) => ({
      name,
      status,
      description: null,
      url: null,
      startedAt: null,
      finishedAt: null,
    })),
  })

  it("waits for a job that starts when another ends", () => {
    const settled = makeChecksSettled(pace)
    assert.isUndefined(settled(read(0, { changes: "running" })))
    assert.isUndefined(settled(read(60, { changes: "success" })))
    assert.isUndefined(settled(read(65, { changes: "success", test: "running" })))
    assert.isUndefined(settled(read(120, { changes: "success", test: "failure" })))
    // The same reading looked at twice is no later than it was.
    assert.isUndefined(settled(read(120, { changes: "success", test: "failure" })))
    assert.strictEqual(settled(read(136, { changes: "success", test: "failure" })), "failed")
  })

  it("gives up on checks only once none showed on the newest commit", () => {
    const settled = makeChecksSettled(pace)
    assert.isUndefined(settled(read(0, {})))
    assert.isUndefined(settled(read(170, {}, "b")))
    assert.isUndefined(settled(read(200, {}, "b")))
    assert.strictEqual(settled(read(351, {}, "b")), "none")
  })
})
