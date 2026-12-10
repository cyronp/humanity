import {
  MAX_SECRET_FINDINGS,
  type SecretFinding,
  scanDiffForSecrets,
  scanFileForSecrets,
} from "@humanity/contracts"
import { Effect } from "effect"
import { readFile, stat } from "node:fs/promises"
import { join } from "node:path"
import type { GitService } from "./GitService.ts"

type Git = GitService["Service"]

const MAX_SCANNED_FILE_BYTES = 1_000_000

const DIFF = ["diff", "--no-color", "--no-ext-diff", "--unified=0"]

const pathspecs = (paths: ReadonlyArray<string> | undefined): ReadonlyArray<string> =>
  paths === undefined || paths.length === 0
    ? []
    : ["--", ...paths.map((path) => `:(literal)${path}`)]

const quietly = (effect: Effect.Effect<string, unknown>) =>
  effect.pipe(
    Effect.catch((error) =>
      Effect.as(
        Effect.logWarning("secret scan could not read a diff", { error: String(error) }),
        "",
      ),
    ),
  )

const readText = (path: string) =>
  Effect.tryPromise(async () => {
    const info = await stat(path)
    if (!info.isFile() || info.size > MAX_SCANNED_FILE_BYTES) return undefined
    const bytes = await readFile(path)
    return bytes.includes(0) ? undefined : bytes.toString("utf8")
  }).pipe(Effect.orElseSucceed(() => undefined))

const capped = (findings: ReadonlyArray<SecretFinding>) => findings.slice(0, MAX_SECRET_FINDINGS)

export const scanUncommitted = (
  git: Git,
  cwd: string,
  paths: ReadonlyArray<string> | undefined,
  sensitivePaths: ReadonlyArray<string>,
): Effect.Effect<ReadonlyArray<SecretFinding>> =>
  Effect.gen(function* () {
    const spec = pathspecs(paths)
    const hasHead = yield* git.hasCommit(cwd, "HEAD").pipe(Effect.orElseSucceed(() => false))
    const tracked = hasHead
      ? yield* quietly(git.exec(cwd, [...DIFF, "HEAD", ...spec]))
      : [
          yield* quietly(git.exec(cwd, [...DIFF, "--cached", ...spec])),
          yield* quietly(git.exec(cwd, [...DIFF, ...spec])),
        ].join("\n")
    const findings = [...scanDiffForSecrets(tracked, sensitivePaths)]
    const untracked = yield* quietly(
      git.exec(cwd, ["ls-files", "--others", "--exclude-standard", "-z", ...spec]),
    )
    for (const file of untracked.split("\0").filter((name) => name !== "")) {
      if (findings.length >= MAX_SECRET_FINDINGS) break
      const content = yield* readText(join(cwd, file))
      findings.push(
        ...(content === undefined
          ? scanFileForSecrets(file, "", sensitivePaths)
          : scanFileForSecrets(file, content, sensitivePaths)),
      )
    }
    return capped(findings)
  })

export const scanUnpushed = (
  git: Git,
  cwd: string,
  branch: string,
  sensitivePaths: ReadonlyArray<string>,
): Effect.Effect<ReadonlyArray<SecretFinding>> =>
  Effect.gen(function* () {
    const upstream = yield* git
      .revParse(cwd, `refs/remotes/origin/${branch}`)
      .pipe(Effect.orElseSucceed(() => undefined))
    const range =
      upstream === undefined
        ? yield* Effect.gen(function* () {
            const main = yield* git.defaultBranch(cwd).pipe(Effect.orElseSucceed(() => undefined))
            if (main === undefined) return undefined
            const base = yield* git
              .revParse(cwd, `refs/remotes/origin/${main}`)
              .pipe(Effect.orElseSucceed(() => undefined))
            return base === undefined ? undefined : `${base}...HEAD`
          })
        : `${upstream}..HEAD`
    if (range === undefined) return []
    const diff = yield* quietly(git.exec(cwd, [...DIFF, range]))
    return capped(scanDiffForSecrets(diff, sensitivePaths))
  })
