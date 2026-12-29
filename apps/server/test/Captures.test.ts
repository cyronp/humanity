import { assert, describe, it, vi } from "@effect/vitest"
import type { CaptureDraft, VisualStep } from "@humanity/contracts"
import { Effect } from "effect"
import { existsSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { CaptureService } from "../src/services/CaptureService.ts"
import { SessionService } from "../src/services/SessionService.ts"
import { addProject, services, setup } from "./sessionHelpers.ts"

// Real Git work: slow on Windows.
vi.setConfig({ testTimeout: 60_000 })

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

const draft = (role: CaptureDraft["role"], bytes: Buffer = PNG): CaptureDraft => ({
  pairId: "pair",
  role,
  label: "Home",
  frame: {
    url: "http://localhost:3000/?token=abc123secret&page=2",
    width: 800,
    height: 600,
    scale: 1,
    scrollX: 0,
    scrollY: 0,
  },
  manual: false,
  consoleErrors: 0,
  networkErrors: 0,
  image: { name: "home.png", data: bytes.toString("base64") },
})

const steps: ReadonlyArray<VisualStep> = [
  { _tag: "Navigate", path: "/" },
  { _tag: "Visible", selector: "#save", label: "Save" },
]

describe("visual evidence", () => {
  it.live("keeps one before and one after, and removes the files with the thread", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const captures = yield* CaptureService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({ projectId: project.id })
        const other = yield* sessions.create({ projectId: project.id })
        const first = yield* captures.add(thread.id, draft("before"))
        assert.notInclude(first.frame.url, "abc123secret")
        yield* captures.setMasks(thread.id, "pair", [{ x: 0, y: 0, width: 10, height: 10 }])
        const second = yield* captures.add(thread.id, draft("before"))
        assert.lengthOf(second.masks, 1)
        yield* captures.add(thread.id, draft("after"))
        const evidence = yield* captures.evidence(thread.id)
        assert.deepStrictEqual(
          evidence.captures.map((each) => each.role),
          ["before", "after"],
        )
        assert.lengthOf(readdirSync(join(home, "captures", thread.id)), 2)
        assert.strictEqual(yield* captures.image(thread.id, second.id), PNG.toString("base64"))
        yield* Effect.flip(captures.image(other.id, second.id))
        const notPicture = yield* Effect.flip(
          captures.add(thread.id, draft("after", Buffer.from("<script>"))),
        )
        assert.strictEqual(notPicture._tag, "CaptureUnavailable")

        yield* sessions.remove(thread.id, { removeWorktree: false })
        assert.isFalse(existsSync(join(home, "captures", thread.id)))
      }).pipe(Effect.provide(services(home, () => [])))
    }),
  )

  it.live("calls a flow's result outdated once the code changes", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup()
      yield* Effect.gen(function* () {
        const sessions = yield* SessionService
        const captures = yield* CaptureService
        const project = yield* addProject(repo)
        const thread = yield* sessions.create({ projectId: project.id })
        const flow = yield* captures.saveFlow(thread.id, { name: "Save", steps })
        const result = yield* captures.recordResult(thread.id, {
          flowId: flow.id,
          viewport: "Desktop",
          outcome: "failed",
          step: 1,
          detail: "Save is not visible",
          captureId: "someone else's",
          consoleErrors: 1,
          networkErrors: 0,
        })
        assert.strictEqual(result.freshness, "current")
        assert.isNull(result.captureId)
        writeFileSync(join(repo, "new.txt"), "changed")
        assert.strictEqual((yield* captures.evidence(thread.id)).results[0]?.freshness, "outdated")
        yield* captures.saveFlow(thread.id, { id: flow.id, name: "Renamed", steps })
        assert.lengthOf((yield* captures.evidence(thread.id)).results, 1)
        yield* captures.saveFlow(thread.id, {
          id: flow.id,
          name: "Renamed",
          steps: steps.slice(0, 1),
        })
        assert.lengthOf((yield* captures.evidence(thread.id)).results, 0)
      }).pipe(Effect.provide(services(home, () => [])))
    }),
  )
})
