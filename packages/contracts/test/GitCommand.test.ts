import { describe, expect, it } from "vitest"
import { foldersNamedIn, gitVerbsIn } from "../src/index.ts"

describe("git commands in a shell command", () => {
  it("finds a commit or a push anywhere in the line", () => {
    expect(gitVerbsIn('git commit -m "x"')).toEqual(["commit"])
    expect(gitVerbsIn("npm test && git -C app push origin HEAD")).toEqual(["push"])
    expect(gitVerbsIn("git --no-pager commit --amend")).toEqual(["commit"])
    expect(gitVerbsIn("(cd app; git push)")).toEqual(["push"])
    expect(gitVerbsIn("npm test\ngit push")).toEqual(["push"])
  })

  it("finds both when a line does both", () => {
    expect(gitVerbsIn("git add -A && git commit -m wip && git push")).toEqual(["commit", "push"])
  })

  it("leaves other commands alone", () => {
    for (const command of [
      "git status",
      "echo legit commit",
      "git stash push",
      "git log --grep push",
      "git",
      "git -C",
      "",
    ]) {
      expect(gitVerbsIn(command), command).toEqual([])
    }
  })

  it("reads git by its Windows names, by a full path and in any case", () => {
    expect(gitVerbsIn("git.exe push")).toEqual(["push"])
    expect(gitVerbsIn("GIT push")).toEqual(["push"])
    expect(gitVerbsIn("/usr/bin/git push")).toEqual(["push"])
    expect(gitVerbsIn('& "C:\\Program Files\\Git\\bin\\git.exe" push')).toEqual(["push"])
  })

  it("steps over options whose value has spaces", () => {
    expect(gitVerbsIn('git -C "C:/my repo" push')).toEqual(["push"])
    expect(gitVerbsIn("git -c user.name='A B' --git-dir '/a b/.git' commit")).toEqual(["commit"])
    expect(gitVerbsIn("git --work-tree=x push")).toEqual(["push"])
  })

  it("looks inside a command handed to another shell, and past a stray quote", () => {
    expect(gitVerbsIn("bash -c 'npm test && git push'")).toEqual(["push"])
    expect(gitVerbsIn('echo "$(git push)"')).toEqual(["push"])
    expect(gitVerbsIn("git commit -F - <<EOF\nit's done\nEOF\ngit push")).toEqual([
      "commit",
      "push",
    ])
  })

  it("runs in linear time on a long run of options", () => {
    const started = performance.now()
    expect(gitVerbsIn(`git${" -c".repeat(50_000)}`)).toEqual([])
    expect(gitVerbsIn(`${"git ".repeat(50_000)}`)).toEqual([])
    expect(performance.now() - started).toBeLessThan(1_000)
  })
})

describe("the folders a shell command names", () => {
  it("reads the ones it goes to and the ones git is pointed at", () => {
    expect(foldersNamedIn("cd app && git push")).toEqual(["app"])
    expect(foldersNamedIn('cd "/c/my work/api"; git commit -m x')).toEqual(["/c/my work/api"])
    expect(foldersNamedIn("git -C ~/work/api push")).toEqual(["~/work/api"])
    expect(foldersNamedIn("git --git-dir=/srv/api/.git push")).toEqual(["/srv/api/.git"])
    expect(foldersNamedIn("Set-Location C:/work; git push")).toEqual(["C:/work"])
    expect(foldersNamedIn("bash -c 'cd app && git push'")).toEqual(["app"])
  })

  it("names none for a command that stays where it is", () => {
    expect(foldersNamedIn("git add -A && git commit -m wip")).toEqual([])
    expect(foldersNamedIn("cd - && git push")).toEqual([])
  })
})
