import { type CheckRevision, sensitiveMatcher } from "@humanity/contracts"
import { Effect } from "effect"
import { createHash } from "node:crypto"
import { lstat, readFile, realpath } from "node:fs/promises"
import { resolve } from "node:path"
import { isInsideDir, isSamePath } from "../paths.ts"
import type { GitService } from "../services/GitService.ts"

// Bound extra work on large or generated trees. Incomplete captures cannot verify a pass.
const MAX_PATHS = 500
const MAX_BYTES = 32 * 1024 * 1024

const fingerprint = async (
  cwd: string,
  status: string,
  patterns: ReadonlyArray<string>,
): Promise<CheckRevision | null> => {
  const entries = status.split("\0").filter(Boolean)
  const head = entries.find((line) => line.startsWith("# branch.oid "))?.slice(13)
  if (!head || head === "(initial)" || entries.length > MAX_PATHS) return null
  const sensitive = sensitiveMatcher(patterns)
  const root = await realpath(cwd)
  const hash = createHash("sha256").update(root).update("\0").update(head)
  let bytes = 0
  for (const entry of entries) {
    if (entry.startsWith("# ")) continue
    // Ordinary porcelain v2 entries carry the staged blob id and both file modes.
    // Unmerged entries, submodules and paths we cannot decode are ambiguous.
    const ordinary = /^1 (..) N\.\.\. (?:\S+ ){5}([\s\S]+)$/.exec(entry)
    const path = entry.startsWith("? ") ? entry.slice(2) : ordinary?.[2]
    if (!path || path.includes("\uFFFD") || sensitive(path)) return null
    hash.update("\0").update(entry).update("\0")
    if (ordinary?.[1]?.endsWith("D") || ordinary?.[1] === "D.") continue
    const file = resolve(root, path)
    if (!isInsideDir(root, file) || !isSamePath(file, await realpath(file))) return null
    const info = await lstat(file)
    bytes += info.size
    if (!info.isFile() || bytes > MAX_BYTES) return null
    hash.update(
      createHash("sha256")
        .update(await readFile(file))
        .digest(),
    )
  }
  return { head, fingerprint: hash.digest("hex") }
}

export const checkRevision = (
  git: GitService["Service"],
  cwd: string,
  patterns: ReadonlyArray<string>,
) =>
  git
    .exec(cwd, [
      "--no-optional-locks",
      "status",
      "--porcelain=v2",
      "-z",
      "--branch",
      "--no-ahead-behind",
      "--no-renames",
      "--untracked-files=all",
      "--ignore-submodules=none",
    ])
    .pipe(
      Effect.flatMap((status) => Effect.tryPromise(() => fingerprint(cwd, status, patterns))),
      Effect.timeout("5 seconds"),
      Effect.orElseSucceed(() => null),
    )
