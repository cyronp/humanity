import { Effect, type FileSystem } from "effect"
import { join } from "node:path"
import { isInsideDir } from "../paths.ts"
import type { GitService } from "./GitService.ts"

/** Removes what the project's history has and the restored files do not. */
export const removeUnlisted = (
  git: GitService["Service"],
  fs: FileSystem.FileSystem,
  target: string,
  listed: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const list = (args: ReadonlyArray<string>) =>
      Effect.map(git.exec(target, ["ls-files", "-z", ...args]), (out) =>
        out.split("\0").filter((path) => path !== ""),
      )
    const ignored = new Set(yield* list(["--cached", "--ignored", "--exclude-standard"]))
    const kept = new Set(listed)
    for (const path of yield* list([])) {
      if (kept.has(path) || ignored.has(path)) continue
      const absolute = join(target, path)
      if (!isInsideDir(target, absolute)) continue
      yield* fs.remove(absolute, { force: true }).pipe(Effect.ignore)
    }
  })
