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

export const UNSCANNED: SecretFinding = {
  file: "All changes",
  line: null,
  kind: "Not scanned",
  excerpt: "git could not read them",
}

const orUnscanned = (
  findings: Effect.Effect<ReadonlyArray<SecretFinding>, unknown>,
): Effect.Effect<ReadonlyArray<SecretFinding>> =>
  findings.pipe(
    Effect.catch((error) =>
      Effect.as(
        Effect.logWarning("secret scan could not read the changes", { error: String(error) }),
        [UNSCANNED],
      ),
    ),
  )

const EMPTY_TREE_SHA1 = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
const EMPTY_TREE_SHA256 = "6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321"

const emptyTreeFor = (head: string) =>
  head.length === EMPTY_TREE_SHA256.length ? EMPTY_TREE_SHA256 : EMPTY_TREE_SHA1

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
    const hasHead = yield* git.hasCommit(cwd, "HEAD")
    const tracked = hasHead
      ? yield* git.exec(cwd, [...DIFF, "HEAD", ...spec])
      : [
          yield* git.exec(cwd, [...DIFF, "--cached", ...spec]),
          yield* git.exec(cwd, [...DIFF, ...spec]),
        ].join("\n")
    const findings = [...scanDiffForSecrets(tracked, sensitivePaths)]
    const untracked = yield* git.exec(cwd, [
      "ls-files",
      "--others",
      "--exclude-standard",
      "-z",
      ...spec,
    ])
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
  }).pipe(orUnscanned)

const pushedBase = (git: Git, cwd: string) =>
  Effect.gen(function* () {
    for (const branch of [yield* git.defaultBranch(cwd), "main", "master"]) {
      const found = yield* git.revParse(cwd, `refs/remotes/origin/${branch}`)
      if (found !== undefined) return found
    }
    return undefined
  })

export const scanUnpushed = (
  git: Git,
  cwd: string,
  branch: string,
  sensitivePaths: ReadonlyArray<string>,
): Effect.Effect<ReadonlyArray<SecretFinding>> =>
  Effect.gen(function* () {
    const head = yield* git.revParse(cwd, "HEAD")
    if (head === undefined) return []
    const upstream = yield* git.revParse(cwd, `refs/remotes/origin/${branch}`)
    const main = upstream === undefined ? yield* pushedBase(git, cwd) : undefined
    const range =
      upstream !== undefined
        ? [`${upstream}..${head}`]
        : main !== undefined
          ? [`${main}...${head}`]
          : [emptyTreeFor(head), head]
    const diff = yield* git.exec(cwd, [...DIFF, ...range])
    return capped(scanDiffForSecrets(diff, sensitivePaths))
  }).pipe(orUnscanned)
