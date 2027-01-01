import type { CheckpointChange, FileDiff, TurnChanges } from "@humanity/contracts"
import { countChanges, parseUnifiedDiff } from "@humanity/diff"
import { Cache, Context, Data, Effect, Exit, FileSystem, Layer } from "effect"
import { randomUUID } from "node:crypto"
import { join, resolve } from "node:path"
import { isTestPath } from "../checks/testPaths.ts"
import { isInsideDir } from "../paths.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { type DiffOptions, diffFlags, GitService, parseNumstatZ } from "../services/GitService.ts"

export const diffTotals = (files: ReadonlyArray<FileDiff>) => {
  let additions = 0
  let deletions = 0
  for (const file of files) {
    const counted = countChanges(file.hunks)
    additions += counted.added
    deletions += counted.removed
  }
  return { files: files.length, additions, deletions }
}

export class CheckpointFailed extends Data.TaggedError("CheckpointFailed")<{
  readonly reason: string
}> {}

const PATHS_PER_CALL = 200

const SHADOW_CONFIG = [
  "-c",
  "core.autocrlf=false",
  "-c",
  "core.safecrlf=false",
  "-c",
  "core.quotepath=false",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "core.longpaths=true",
  "-c",
  "core.hooksPath=",
  "-c",
  "commit.gpgSign=false",
  "-c",
  "user.name=Humanity",
  "-c",
  "user.email=checkpoints@humanity.invalid",
  "-c",
  "color.ui=never",
]

const STORE_AS_ONE_PACK = ["-c", "core.bigFileThreshold=1"]

const SHADOW_ATTRIBUTES = "* -text -filter -ident -working-tree-encoding\n"

const chunks = <A>(items: ReadonlyArray<A>, size: number): Array<ReadonlyArray<A>> =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  )

export const parseNulList = (output: string): ReadonlyArray<string> =>
  output.split("\0").filter((entry) => entry !== "")

export const parseNameStatus = (output: string): ReadonlyArray<CheckpointChange> => {
  const fields = output.split("\0")
  const changes: Array<CheckpointChange> = []
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const status = fields[index]
    const path = fields[index + 1]
    if (status === undefined || path === undefined || path === "") continue
    const since =
      status === "A" ? "added" : status === "D" ? "deleted" : status === "" ? undefined : "modified"
    if (since !== undefined) changes.push({ path, since })
  }
  return changes
}

const isGitPath = (path: string) =>
  path.split(/[\\/]/).some((segment) => segment.toLowerCase() === ".git")

export class CheckpointStore extends Context.Service<
  CheckpointStore,
  {
    readonly snapshot: (
      sessionId: string,
      folder: string,
      parent: string | undefined,
    ) => Effect.Effect<string, CheckpointFailed>
    readonly changesSince: (
      sessionId: string,
      folder: string,
      checkpoint: string,
    ) => Effect.Effect<
      { readonly current: string; readonly changes: ReadonlyArray<CheckpointChange> },
      CheckpointFailed
    >
    readonly restore: (
      sessionId: string,
      folder: string,
      checkpoint: string,
      current: string,
    ) => Effect.Effect<ReadonlyArray<CheckpointChange>, CheckpointFailed>
    readonly materialize: (
      sessionId: string,
      checkpoint: string,
      target: string,
    ) => Effect.Effect<ReadonlyArray<string>, CheckpointFailed>
    readonly totals: (
      sessionId: string,
      folder: string,
      from: string,
      to: string,
    ) => Effect.Effect<
      ReturnType<typeof diffTotals> & Pick<TurnChanges, "testsChanged">,
      CheckpointFailed
    >
    readonly fileDiffs: (
      sessionId: string,
      folder: string,
      from: string,
      to: string,
      options?: DiffOptions,
    ) => Effect.Effect<ReadonlyArray<FileDiff>, CheckpointFailed>
    readonly changedPaths: (
      sessionId: string,
      folder: string,
      from: string,
      to: string,
    ) => Effect.Effect<ReadonlyArray<string>, CheckpointFailed>
    /** The tree of each of these commits whose files are still kept. */
    readonly trees: (
      sessionId: string,
      commits: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlyMap<string, string>>
    readonly remove: (sessionId: string) => Effect.Effect<void>
  }
>()("humanity/CheckpointStore") {
  static readonly layer = Layer.effect(
    CheckpointStore,
    Effect.gen(function* () {
      const git = yield* GitService
      const fs = yield* FileSystem.FileSystem
      const config = yield* ServerConfig

      const shadowDir = (sessionId: string) => join(config.checkpointsDir, sessionId)

      const run = (sessionId: string, folder: string, args: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          const result = yield* git
            .execResult(folder, [
              `--git-dir=${shadowDir(sessionId)}`,
              `--work-tree=${folder}`,
              ...SHADOW_CONFIG,
              ...args,
            ])
            .pipe(Effect.mapError((error) => new CheckpointFailed({ reason: error.message })))
          if (result.exitCode !== 0) {
            return yield* new CheckpointFailed({
              reason: result.stderr.trim() || `git ${args[0] ?? ""} failed`,
            })
          }
          return result.stdout
        })

      const projectExcludes = (folder: string) =>
        Effect.gen(function* () {
          if (isInsideDir(config.threadsDir, folder)) return ""
          const result = yield* git.execResult(folder, ["rev-parse", "--git-path", "info/exclude"])
          if (result.exitCode !== 0) return ""
          const path = resolve(folder, result.stdout.trim())
          return yield* fs.readFileString(path).pipe(Effect.orElseSucceed(() => ""))
        }).pipe(Effect.orElseSucceed(() => ""))

      // Commit IDs are immutable. Keep only the latest tree for each active shadow.
      const lastTree = new Map<string, { commit: string; tree: string }>()
      const writeIfChanged = (path: string, contents: string) =>
        Effect.gen(function* () {
          const current = yield* fs.readFileString(path).pipe(Effect.orElseSucceed(() => undefined))
          if (current !== contents) yield* fs.writeFileString(path, contents)
        })
      const ensureShadow = (sessionId: string, folder: string) =>
        Effect.gen(function* () {
          const dir = shadowDir(sessionId)
          const fail = (error: { readonly message: string }) =>
            new CheckpointFailed({ reason: error.message })
          if (!(yield* fs.exists(join(dir, "HEAD")).pipe(Effect.orElseSucceed(() => false)))) {
            lastTree.delete(sessionId)
            yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.mapError(fail))
            const init = yield* git
              .execResult(config.checkpointsDir, ["init", "--quiet", "--bare", dir])
              .pipe(Effect.mapError(fail))
            if (init.exitCode !== 0) {
              return yield* new CheckpointFailed({
                reason: init.stderr.trim() || "git init failed",
              })
            }
          }
          yield* fs
            .makeDirectory(join(dir, "info"), { recursive: true })
            .pipe(Effect.mapError(fail))
          yield* writeIfChanged(join(dir, "info", "attributes"), SHADOW_ATTRIBUTES).pipe(
            Effect.mapError(fail),
          )
          yield* writeIfChanged(join(dir, "info", "exclude"), yield* projectExcludes(folder)).pipe(
            Effect.mapError(fail),
          )
        })

      const writeTree = (sessionId: string, folder: string) =>
        Effect.gen(function* () {
          yield* ensureShadow(sessionId, folder)
          const indexed = yield* fs
            .exists(join(shadowDir(sessionId), "index"))
            .pipe(Effect.orElseSucceed(() => true))
          yield* run(sessionId, folder, [
            ...(indexed ? [] : STORE_AS_ONE_PACK),
            "add",
            "--all",
            "--ignore-errors",
            "--",
            ".",
          ]).pipe(
            Effect.catch((error) =>
              Effect.logWarning("some files were left out of a checkpoint", error.reason),
            ),
          )
          return (yield* run(sessionId, folder, ["write-tree"])).trim()
        })

      const commitTree = (
        sessionId: string,
        folder: string,
        tree: string,
        parent: string | undefined,
      ) =>
        Effect.map(
          run(sessionId, folder, [
            "commit-tree",
            tree,
            ...(parent === undefined ? [] : ["-p", parent]),
            "-m",
            "checkpoint",
          ]),
          (out) => out.trim(),
        )

      const snapshot = (sessionId: string, folder: string, parent: string | undefined) =>
        Effect.gen(function* () {
          const tree = yield* writeTree(sessionId, folder)
          if (parent !== undefined) {
            const known = lastTree.get(sessionId)
            const parentTree =
              known?.commit === parent
                ? known.tree
                : yield* run(sessionId, folder, ["rev-parse", `${parent}^{tree}`]).pipe(
                    Effect.map((out) => out.trim()),
                    Effect.orElseSucceed(() => ""),
                  )
            if (parentTree === tree) {
              lastTree.set(sessionId, { commit: parent, tree })
              return parent
            }
          }
          const commit = yield* commitTree(sessionId, folder, tree, parent)
          yield* run(sessionId, folder, ["update-ref", "refs/heads/checkpoints", commit])
          lastTree.set(sessionId, { commit, tree })
          return commit
        })

      const diff = (sessionId: string, folder: string, from: string, to: string) =>
        Effect.map(
          run(sessionId, folder, ["diff", "--name-status", "--no-renames", "-z", from, to]),
          parseNameStatus,
        )

      const latest = (sessionId: string, folder: string) =>
        run(sessionId, folder, ["rev-parse", "--verify", "--quiet", "refs/heads/checkpoints"]).pipe(
          Effect.map((out) => out.trim() || undefined),
          Effect.orElseSucceed(() => undefined),
        )

      const changesSince = (sessionId: string, folder: string, checkpoint: string) =>
        Effect.gen(function* () {
          const current = yield* snapshot(sessionId, folder, yield* latest(sessionId, folder))
          return { current, changes: yield* diff(sessionId, folder, checkpoint, current) }
        })

      const checkoutPaths = (
        sessionId: string,
        folder: string,
        commit: string,
        paths: ReadonlyArray<string>,
      ) =>
        Effect.forEach(
          chunks(paths, PATHS_PER_CALL),
          (chunk) =>
            run(sessionId, folder, [
              "checkout",
              "--no-overlay",
              commit,
              "--",
              ...chunk.map((path) => `:(literal)${path}`),
            ]),
          { discard: true },
        )

      const restore = (sessionId: string, folder: string, checkpoint: string, current: string) =>
        Effect.gen(function* () {
          const changes = yield* diff(sessionId, folder, checkpoint, current)
          const unsafe = changes.find(
            (change) =>
              isGitPath(change.path) || !isInsideDir(folder, resolve(folder, change.path)),
          )
          if (unsafe !== undefined) {
            return yield* new CheckpointFailed({
              reason: `${unsafe.path} is outside the thread's folder.`,
            })
          }
          const paths = changes.map((change) => change.path)
          yield* checkoutPaths(sessionId, folder, checkpoint, paths).pipe(
            Effect.tapError(() =>
              checkoutPaths(sessionId, folder, current, paths).pipe(Effect.ignore),
            ),
          )
          return changes
        })

      const materialize = (sessionId: string, checkpoint: string, target: string) =>
        Effect.gen(function* () {
          const index = join(shadowDir(sessionId), `materialize-${randomUUID()}.index`)
          const inTarget = (args: ReadonlyArray<string>) =>
            Effect.gen(function* () {
              const result = yield* git
                .execResult(
                  target,
                  [
                    `--git-dir=${shadowDir(sessionId)}`,
                    `--work-tree=${target}`,
                    ...SHADOW_CONFIG,
                    ...args,
                  ],
                  { GIT_INDEX_FILE: index },
                )
                .pipe(Effect.mapError((error) => new CheckpointFailed({ reason: error.message })))
              if (result.exitCode !== 0) {
                return yield* new CheckpointFailed({
                  reason: result.stderr.trim() || `git ${args[0] ?? ""} failed`,
                })
              }
              return result.stdout
            })
          return yield* Effect.gen(function* () {
            yield* inTarget(["read-tree", checkpoint])
            yield* inTarget(["checkout-index", "--all", "--force"])
            const listed = yield* inTarget(["ls-tree", "-r", "-z", "--name-only", checkpoint])
            return parseNulList(listed)
          }).pipe(Effect.ensuring(fs.remove(index, { force: true }).pipe(Effect.ignore)))
        })

      const trees = (sessionId: string, commits: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          const dir = shadowDir(sessionId)
          if (!(yield* fs.exists(join(dir, "HEAD")))) return new Map<string, string>()
          const found = yield* Effect.forEach(
            [...new Set(commits)],
            (commit) =>
              Effect.map(
                git.execResult(dir, ["rev-parse", "--verify", "--quiet", `${commit}^{tree}`]),
                (result) => [commit, result.exitCode === 0 ? result.stdout.trim() : ""] as const,
              ),
            { concurrency: 4 },
          )
          return new Map(found.filter(([, tree]) => tree !== ""))
        }).pipe(Effect.orElseSucceed(() => new Map<string, string>()))

      const remove = (sessionId: string) =>
        Effect.suspend(() => {
          lastTree.delete(sessionId)
          return fs
            .remove(shadowDir(sessionId), { recursive: true, force: true })
            .pipe(Effect.ignore)
        })

      const pathCache = yield* Cache.makeWith(
        ({
          sessionId,
          folder,
          from,
          to,
        }: {
          sessionId: string
          folder: string
          from: string
          to: string
        }) =>
          Effect.map(
            run(sessionId, folder, ["diff", "--name-only", "--no-renames", "-z", from, to, "--"]),
            parseNulList,
          ),
        {
          capacity: 512,
          timeToLive: (exit) =>
            Exit.isSuccess(exit) && exit.value.length <= 2000 ? "15 minutes" : 0,
        },
      )
      const changedPaths = (sessionId: string, folder: string, from: string, to: string) =>
        from === to ? Effect.succeed([]) : Cache.get(pathCache, { sessionId, folder, from, to })

      const totals = (sessionId: string, folder: string, from: string, to: string) =>
        from === to
          ? Effect.succeed(diffTotals([]))
          : Effect.map(
              run(sessionId, folder, [
                "diff",
                "--no-ext-diff",
                "--find-renames",
                "--numstat",
                "-z",
                from,
                to,
                "--",
              ]),
              (output) => {
                const entries = parseNumstatZ(output)
                let additions = 0,
                  deletions = 0
                for (const entry of entries) {
                  additions += entry.additions
                  deletions += entry.deletions
                }
                // New tests, and lines only added to one, take nothing away.
                const testsChanged = entries.some(
                  (entry) => entry.deletions > 0 && isTestPath(entry.path),
                )
                return {
                  files: entries.length,
                  additions,
                  deletions,
                  ...(testsChanged ? { testsChanged } : {}),
                }
              },
            )

      const fileDiffs = (
        sessionId: string,
        folder: string,
        from: string,
        to: string,
        options: DiffOptions = {},
      ) =>
        from === to
          ? Effect.succeed([])
          : Effect.map(
              run(sessionId, folder, [
                "diff",
                "--no-color",
                "--no-ext-diff",
                "--find-renames",
                ...diffFlags(options),
                from,
                to,
                "--",
              ]),
              parseUnifiedDiff,
            )

      return CheckpointStore.of({
        snapshot,
        changesSince,
        restore,
        materialize,
        totals,
        fileDiffs,
        changedPaths,
        trees,
        remove,
      })
    }),
  )
}
