import { assert, describe, it } from "@effect/vitest"
import { DEFAULT_PROJECT_SETTINGS } from "@humanity/contracts"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { Effect } from "effect"
import { classifyNpmScript, discoverNpmChecks } from "../src/checks/discover.ts"
import { ProjectService } from "../src/services/ProjectService.ts"
import { addProject, services, setup } from "./sessionHelpers.ts"

describe("automatic check discovery", () => {
  it("classifies standard npm check scripts and skips dev, watch, fix and unsafe names", () => {
    assert.strictEqual(classifyNpmScript("lint")?.category, "lint")
    assert.strictEqual(classifyNpmScript("typecheck")?.category, "typecheck")
    assert.strictEqual(classifyNpmScript("type-check")?.category, "typecheck")
    assert.strictEqual(classifyNpmScript("test")?.category, "test")
    assert.strictEqual(classifyNpmScript("test:unit")?.category, "test")
    assert.strictEqual(classifyNpmScript("build")?.category, "build")
    assert.strictEqual(classifyNpmScript("test:e2e")?.category, "e2e")
    assert.isNull(classifyNpmScript("dev"))
    assert.isNull(classifyNpmScript("test:watch"))
    assert.isNull(classifyNpmScript("lint:fix"))
    assert.isNull(classifyNpmScript("prepare"))
    assert.isNull(classifyNpmScript("test && rm -rf /"))
  })

  it.live("discovers root and workspace scripts in a monorepo without executing any script", () =>
    Effect.gen(function* () {
      const { home, repo } = yield* setup({
        "package.json": JSON.stringify({
          name: "demo-mono",
          workspaces: ["apps/*", "packages/*"],
          scripts: {
            dev: "turbo run dev",
            lint: "node -e \"require('fs').writeFileSync('RAN_LINT','1')\"",
            typecheck: "turbo run typecheck",
            test: "turbo run test",
            build: "turbo run build",
            "lint:fix": "eslint --fix",
          },
        }),
      })
      const webDir = join(repo, "apps", "web")
      const apiDir = join(repo, "packages", "api")
      mkdirSync(webDir, { recursive: true })
      mkdirSync(apiDir, { recursive: true })
      writeFileSync(
        join(webDir, "package.json"),
        JSON.stringify({
          name: "@demo/web",
          scripts: {
            dev: "vite",
            test: "vitest run",
            "test:e2e": "playwright test",
          },
        }),
      )
      writeFileSync(
        join(apiDir, "package.json"),
        JSON.stringify({
          name: "@demo/api",
          scripts: {
            lint: "eslint .",
            "test:unit": "vitest run",
          },
        }),
      )

      yield* Effect.gen(function* () {
        const projects = yield* ProjectService
        const project = yield* addProject(repo)
        // Existing settings must stay completely untouched by discovery.
        yield* projects.setSettings(project.id, {
          ...DEFAULT_PROJECT_SETTINGS,
          checks: [{ name: "custom", command: "npm run custom", autoRun: false }],
        })

        const discovered = yield* projects.discoverChecks(project.id)
        // Nothing executed during discovery.
        assert.isFalse(existsSync(join(repo, "RAN_LINT")))

        // Root checks come first with exact npm commands and "." folder.
        const rootSuggestions = discovered.suggestions.filter((s) => s.workingFolder === ".")
        assert.deepStrictEqual(
          rootSuggestions.map((s) => [
            s.name,
            s.command,
            s.selectedByDefault,
            s.recommendedAutoRun,
          ]),
          [
            ["lint", "npm run lint", true, true],
            ["typecheck", "npm run typecheck", true, true],
            ["test", "npm run test", true, true],
            ["build", "npm run build", false, false],
          ],
        )

        // Workspace scripts include exact --workspace commands and working folders.
        const webE2e = discovered.suggestions.find((s) => s.scriptName === "test:e2e")
        assert.isDefined(webE2e)
        assert.strictEqual(webE2e?.workingFolder, "apps/web")
        assert.strictEqual(webE2e?.command, "npm run test:e2e --workspace=@demo/web")
        assert.strictEqual(webE2e?.category, "e2e")

        const apiTest = discovered.suggestions.find(
          (s) => s.workingFolder === "packages/api" && s.category === "test",
        )
        assert.strictEqual(apiTest?.command, "npm run test:unit --workspace=@demo/api")
        // Root already provides test, so sub-package test is not pre-selected.
        assert.isFalse(apiTest?.selectedByDefault)

        // Existing project settings were not altered.
        const refreshed = yield* projects.get(project.id)
        assert.deepStrictEqual(refreshed.settings.checks, [
          { name: "custom", command: "npm run custom", autoRun: false },
        ])
      }).pipe(Effect.provide(services(home, () => [{ text: "ok" }])))
    }),
  )

  it.live(
    "discovers non-workspace subfolders with --prefix and handles projects without scripts",
    () =>
      Effect.gen(function* () {
        const { home, repo } = yield* setup({ "README.md": "empty repo\n" })
        const empty = yield* Effect.promise(() => discoverNpmChecks(repo))
        assert.deepStrictEqual(empty.suggestions, [])

        const frontend = join(repo, "frontend")
        mkdirSync(frontend, { recursive: true })
        writeFileSync(
          join(frontend, "package.json"),
          JSON.stringify({
            name: "frontend",
            scripts: { lint: "eslint .", test: "vitest run" },
          }),
        )
        const nested = yield* Effect.promise(() => discoverNpmChecks(repo))
        assert.deepStrictEqual(
          nested.suggestions.map((s) => [s.name, s.command, s.workingFolder, s.selectedByDefault]),
          [
            ["frontend:lint", "npm --prefix frontend run lint", "frontend", true],
            ["frontend:test", "npm --prefix frontend run test", "frontend", true],
          ],
        )
        assert.isNotEmpty(home)
      }),
  )

  it.live("suggests lint, typecheck and test by default in this repository", () =>
    Effect.gen(function* () {
      const repoRoot = resolve(process.cwd(), "..", "..")
      const discovered = yield* Effect.promise(() => discoverNpmChecks(repoRoot))
      const defaults = discovered.suggestions
        .filter((s) => s.selectedByDefault)
        .map((s) => s.command)
      assert.deepStrictEqual(defaults, ["npm run lint", "npm run typecheck", "npm run test"])
    }),
  )
})
