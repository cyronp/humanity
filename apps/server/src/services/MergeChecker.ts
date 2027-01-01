import {
  isNoProject,
  MAX_MERGED_BRANCHES,
  type MergeCandidate,
  type MergeCheck,
  MergeCheckUnavailable,
  type MergeStep,
  type Project,
  type ProjectNotFound,
} from "@humanity/contracts"
import { Context, Effect, FileSystem, Layer } from "effect"
import { randomUUID } from "node:crypto"
import { mkdir, readdir } from "node:fs/promises"
import { dirname, join } from "node:path"
import { SessionRepo } from "../db/SessionRepo.ts"
import { isInsideDir } from "../paths.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { type GitError, GitService } from "./GitService.ts"
import { ProjectService } from "./ProjectService.ts"
import { removeOnceFree } from "./worktreeLifecycle.ts"

const IDENTITY = ["-c", "user.name=Humanity", "-c", "user.email=humanity@local"]
const FOLDER = "merge-sim"

const unavailable = (reason: string) => new MergeCheckUnavailable({ reason })

export class MergeChecker extends Context.Service<
  MergeChecker,
  {
    readonly candidates: (
      projectId: string,
    ) => Effect.Effect<ReadonlyArray<MergeCandidate>, ProjectNotFound | GitError>
    /** Merges the branches in order in a folder of their own, which is then removed. */
    readonly check: (options: {
      readonly projectId: string
      readonly targetBranch: string
      readonly branches: ReadonlyArray<string>
    }) => Effect.Effect<MergeCheck, ProjectNotFound | GitError | MergeCheckUnavailable>
  }
>()("humanity/MergeChecker") {
  static readonly layer = Layer.effect(
    MergeChecker,
    Effect.gen(function* () {
      const git = yield* GitService
      const fs = yield* FileSystem.FileSystem
      const projects = yield* ProjectService
      const sessions = yield* SessionRepo
      const config = yield* ServerConfig
      const serviceScope = yield* Effect.scope

      // What a daemon that stopped halfway left behind.
      yield* Effect.gen(function* () {
        const allProjects = yield* projects.list
        for (const project of allProjects) {
          const root = join(config.worktreesDir, project.id, FOLDER)
          const entries = yield* Effect.tryPromise(() =>
            readdir(root, { withFileTypes: true }),
          ).pipe(Effect.orElseSucceed(() => []))
          for (const entry of entries) {
            if (!entry.isDirectory()) continue
            const target = join(root, entry.name)
            if (!isInsideDir(config.worktreesDir, target)) continue
            yield* git.worktreeRemove(project.localPath, target).pipe(
              Effect.catch(() => removeOnceFree(fs, target)),
              Effect.ignore,
            )
          }
        }
      }).pipe(Effect.ignore, Effect.forkIn(serviceScope))

      const withWorktree = <A, E>(
        project: Project,
        commit: string,
        fn: (path: string) => Effect.Effect<A, E>,
      ) =>
        Effect.suspend(() => {
          const path = join(config.worktreesDir, project.id, FOLDER, randomUUID().slice(0, 8))
          return Effect.gen(function* () {
            yield* Effect.tryPromise(() => mkdir(dirname(path), { recursive: true })).pipe(
              Effect.mapError((cause) => unavailable(`Could not make a folder: ${String(cause)}`)),
            )
            yield* git.exec(project.localPath, [
              "worktree",
              "add",
              "--quiet",
              "--detach",
              "--",
              path,
              commit,
            ])
            return yield* fn(path)
          }).pipe(
            Effect.ensuring(
              git.worktreeRemove(project.localPath, path).pipe(
                Effect.catch(() => removeOnceFree(fs, path)),
                Effect.ignore,
              ),
            ),
          )
        })

      const mergeInto = (path: string, { branch, commit, uncommittedFiles }: MergeCandidate) =>
        Effect.gen(function* () {
          const merged = yield* git.execResult(path, [
            ...IDENTITY,
            "merge",
            "--no-ff",
            "--no-edit",
            "--no-gpg-sign",
            "--end-of-options",
            commit,
          ])
          const step = { branch, commit, uncommittedFiles }
          if (merged.exitCode === 0) {
            return { ...step, outcome: "merged", conflictingFiles: [], detail: null } as const
          }
          const unmerged = yield* git.exec(path, [
            "-c",
            "core.quotepath=false",
            "diff",
            "--name-only",
            "--diff-filter=U",
            "-z",
          ])
          const conflictingFiles = unmerged.split("\0").filter(Boolean)
          return {
            ...step,
            outcome: "conflict",
            conflictingFiles,
            detail:
              conflictingFiles.length > 0
                ? null
                : merged.stderr.trim() || merged.stdout.trim() || "Git could not merge it.",
          } as const
        })

      const candidates = Effect.fn("MergeChecker.candidates")(function* (projectId: string) {
        if (isNoProject(projectId)) return []
        const project = yield* projects.get(projectId)
        const branches = (yield* git.listBranches(project.localPath)).filter((b) => !b.isRemote)
        const allSessions = yield* sessions.listByProject(projectId)
        const openByBranch = new Map(
          allSessions
            .filter((session) => session.status !== "ended" && session.branch !== null)
            .map((session) => [session.branch!, session] as const),
        )
        const checkoutStatus = yield* git
          .status(project.localPath)
          .pipe(Effect.orElseSucceed(() => ({ branch: null, ahead: 0, behind: 0, entries: [] })))
        const checkoutDirty = checkoutStatus.entries.map((entry) => entry.path)

        const result: Array<MergeCandidate> = []
        for (const branch of branches) {
          const commit = yield* git
            .revParse(project.localPath, branch.name)
            .pipe(Effect.orElseSucceed(() => undefined))
          if (commit === undefined) continue
          const linked = openByBranch.get(branch.name)
          let uncommittedFiles: ReadonlyArray<string> = []
          if (linked !== undefined && linked.inWorktree) {
            const st = yield* git
              .status(linked.worktreePath)
              .pipe(
                Effect.orElseSucceed(() => ({ branch: null, ahead: 0, behind: 0, entries: [] })),
              )
            uncommittedFiles = st.entries.map((entry) => entry.path)
          } else if (branch.isCurrent) {
            uncommittedFiles = checkoutDirty
          }
          result.push({
            branch: branch.name,
            commit,
            isDefault: branch.name === project.defaultBranch,
            isCurrent: branch.isCurrent,
            sessionId: linked?.id ?? null,
            sessionTitle: linked?.title ?? null,
            uncommittedFiles: [...uncommittedFiles],
          })
        }
        return result
      })

      const check = Effect.fn("MergeChecker.check")(function* (options: {
        readonly projectId: string
        readonly targetBranch: string
        readonly branches: ReadonlyArray<string>
      }) {
        if (isNoProject(options.projectId)) {
          return yield* unavailable("Only a project has branches to merge.")
        }
        const names = [...new Set(options.branches)]
        if (names.length === 0) return yield* unavailable("Pick a branch to merge.")
        if (names.length > MAX_MERGED_BRANCHES) {
          return yield* unavailable(`Pick at most ${MAX_MERGED_BRANCHES} branches.`)
        }
        if (names.includes(options.targetBranch)) {
          return yield* unavailable("A branch cannot be merged into itself.")
        }
        const project = yield* projects.get(options.projectId)
        const known = new Map((yield* candidates(project.id)).map((each) => [each.branch, each]))
        const find = (name: string) => {
          const found = known.get(name)
          return found === undefined
            ? Effect.fail(unavailable(`There is no branch "${name}" any more.`))
            : Effect.succeed(found)
        }
        const target = yield* find(options.targetBranch)
        const branches = yield* Effect.forEach(names, find)
        const steps = yield* withWorktree(project, target.commit, (path) =>
          Effect.gen(function* () {
            const done: Array<MergeStep> = []
            for (const branch of branches) {
              done.push(
                done.some(({ outcome }) => outcome !== "merged")
                  ? {
                      branch: branch.branch,
                      commit: branch.commit,
                      uncommittedFiles: branch.uncommittedFiles,
                      outcome: "skipped",
                      conflictingFiles: [],
                      detail: null,
                    }
                  : yield* mergeInto(path, branch),
              )
            }
            return done
          }),
        )
        return {
          projectId: project.id,
          targetBranch: target.branch,
          targetCommit: target.commit,
          targetUncommittedFiles: target.uncommittedFiles,
          steps,
        }
      })

      return MergeChecker.of({ candidates, check })
    }),
  )
}
