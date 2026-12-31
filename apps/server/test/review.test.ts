import { Effect } from "effect"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { isProtectedPath, placeEdit } from "../src/agent/review.ts"

describe("isProtectedPath", () => {
  it("covers git's, the agents' and the editors' own files", () => {
    for (const path of [
      ".git/config",
      ".git/hooks/pre-commit",
      ".git",
      ".claude/settings.json",
      "packages/app/.vscode/tasks.json",
      ".mcp.json",
      ".gitmodules",
      ".Husky/pre-commit",
      ".codex/config.toml",
      "nested\\.GIT\\config",
    ]) {
      expect(isProtectedPath(path), path).toBe(true)
    }
  })

  it("covers the spellings Windows opens as the same file", () => {
    for (const path of [".git./hooks/pre-commit", ".mcp.json.", ".claude /settings.json"]) {
      expect(isProtectedPath(path), path).toBe(true)
    }
    expect(isProtectedPath(".git::$INDEX_ALLOCATION/config")).toBe(true)
  })

  it("leaves ordinary files alone", () => {
    for (const path of ["src/app.ts", ".gitignore", "docs/.mcp.json.md", "git/config"]) {
      expect(isProtectedPath(path), path).toBe(false)
    }
  })
})

describe("placeEdit", () => {
  const folders: Array<string> = []
  const folder = () => {
    const made = mkdtempSync(join(tmpdir(), "humanity-review-"))
    folders.push(made)
    return made
  }
  afterEach(() => {
    for (const made of folders.splice(0)) rmSync(made, { recursive: true, force: true })
  })

  const place = (path: string, worktree: string) =>
    Effect.runPromise(placeEdit("Write", { file_path: path, content: "" }, worktree))

  it("lets a new file in a new folder through", async () => {
    const worktree = folder()
    expect(await place("src/new/file.ts", worktree)).toEqual({
      denial: undefined,
      protectedPath: undefined,
      outsidePath: undefined,
    })
  })

  it("names a protected file, by its real path too", async () => {
    const worktree = folder()
    mkdirSync(join(worktree, ".git"))
    symlinkSync(join(worktree, ".git"), join(worktree, "innocent"), "junction")
    expect((await place(".git/config", worktree)).protectedPath).toBe(".git/config")
    expect((await place("innocent/config", worktree)).protectedPath).toBe("innocent/config")
  })

  it("names a path outside the folder, also behind a link or a move", async () => {
    const worktree = folder()
    const outside = folder()
    symlinkSync(outside, join(worktree, "out"), "junction")
    const real = join(realpathSync.native(outside), "file.txt")
    expect((await place("out/file.txt", worktree)).outsidePath).toBe(real)
    expect((await place(join(outside, "file.txt"), worktree)).outsidePath).toBe(real)
    const moved = await Effect.runPromise(
      placeEdit(
        "ApplyPatch",
        {
          changes: [
            { path: "a.ts", kind: "update", movePath: join(outside, "file.txt"), diff: "" },
          ],
        },
        worktree,
      ),
    )
    expect(moved.outsidePath).toBe(real)
  })

  it("denies a link that leads nowhere, and a patch without files", async () => {
    const worktree = folder()
    symlinkSync(join(folder(), "missing"), join(worktree, "gone"), "junction")
    expect((await place("gone/file.txt", worktree)).denial).toMatch(/could not tell where/)
    const empty = await Effect.runPromise(placeEdit("ApplyPatch", {}, worktree))
    expect(empty.denial).toBe("The patch names no files.")
  })
})
