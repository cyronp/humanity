import { describe, expect, it } from "vitest"
import { parseGitHubFullName, parseGitLabRemote } from "../src/services/GitService.ts"
import {
  FIELD,
  parseBlamePorcelain,
  parseBranches,
  parsePushedBranches,
  parseLog,
  parseStatus,
  parseWorktrees,
  RECORD,
} from "../src/services/gitParsers.ts"

describe("parseLog", () => {
  const fields = (subject: string) =>
    [
      "a".repeat(40),
      "aaaaaaa",
      subject,
      "Ana Lima",
      "ana@example.com",
      "2026-11-20T10:00:00Z",
    ].join(FIELD)

  it("sums each commit's numstat lines, counting a binary file with no lines", () => {
    const output = [
      `${RECORD}${fields("feat: two files")}\n\n12\t3\tsrc/a.ts\n-\t-\timg.png\n`,
      `${RECORD}${fields("chore: empty")}\n`,
      `${RECORD}${fields("docs: rename")}\n\n0\t0\tdocs/{old => new}.md\n`,
    ].join("")
    expect(
      parseLog(output).map(({ subject, files, insertions, deletions }) => ({
        subject,
        files,
        insertions,
        deletions,
      })),
    ).toEqual([
      { subject: "feat: two files", files: 2, insertions: 12, deletions: 3 },
      { subject: "chore: empty", files: 0, insertions: 0, deletions: 0 },
      { subject: "docs: rename", files: 1, insertions: 0, deletions: 0 },
    ])
  })

  it("keeps the author's email apart from their name", () => {
    expect(parseLog(`${RECORD}${fields("x")}\n`)[0]).toMatchObject({
      author: "Ana Lima",
      authorEmail: "ana@example.com",
      shortHash: "aaaaaaa",
    })
  })
})

describe("parseStatus", () => {
  it("reads branch headers including upstream and ahead/behind", () => {
    const output = [
      "# branch.oid 1234567890abcdef",
      "# branch.head feature/x",
      "# branch.upstream origin/feature/x",
      "# branch.ab +3 -1",
      "",
    ].join("\0")
    expect(parseStatus(output)).toEqual({
      branch: "feature/x",
      upstream: "origin/feature/x",
      ahead: 3,
      behind: 1,
      entries: [],
    })
  })

  it("reports a detached HEAD as no branch", () => {
    expect(parseStatus("# branch.oid abc\0# branch.head (detached)\0").branch).toBeNull()
  })

  it("keeps spaces in paths and pairs a rename with its original path", () => {
    const output = [
      "# branch.head main",
      "1 .M N... 100644 100644 100644 aaa bbb src/with space.ts",
      "2 R. N... 100644 100644 100644 aaa bbb R100 new name.ts",
      "old name.ts",
      "1 A. N... 000000 100644 100644 000 bbb added.ts",
      "u UU N... 100644 100644 100644 100644 aaa bbb ccc conflicted file.ts",
      "? untracked dir/file.ts",
      "",
    ].join("\0")

    expect(parseStatus(output).entries).toEqual([
      { path: "src/with space.ts", kind: "modified", staged: false, unstaged: true },
      {
        path: "new name.ts",
        previousPath: "old name.ts",
        kind: "renamed",
        staged: true,
        unstaged: false,
      },
      { path: "added.ts", kind: "added", staged: true, unstaged: false },
      { path: "conflicted file.ts", kind: "conflicted", staged: false, unstaged: true },
      { path: "untracked dir/file.ts", kind: "untracked", staged: false, unstaged: true },
    ])
  })
})

describe("parsePushedBranches", () => {
  it("knows a branch was pushed by its copy on origin or by an upstream of its own name", () => {
    const output = [
      "refs/heads/feat/pushed\t",
      "refs/remotes/origin/feat/pushed\t",
      "refs/heads/feat/merged\trefs/remotes/origin/feat/merged",
      "refs/heads/feat/local\t",
      "refs/heads/feat/fresh\trefs/remotes/origin/main",
      "",
    ].join("\n")
    expect(
      parsePushedBranches(output, [
        "feat/pushed",
        "feat/merged",
        "feat/local",
        "feat/fresh",
        "feat/gone",
      ]),
    ).toEqual(new Set(["feat/pushed", "feat/merged"]))
  })
})

describe("parseBranches", () => {
  const row = (...fields: Array<string>) => fields.join(FIELD)

  it("separates local from remote branches and skips the remote HEAD pointer", () => {
    const date = "2026-11-10T21:58:00-03:00"
    const output = [
      row(
        "refs/heads/main",
        "main",
        "*",
        "origin/main",
        "abc1234",
        "initial commit",
        "Ana",
        date,
        "ahead 2, behind 1",
      ),
      row("refs/heads/topic", "topic", " ", "", "def5678", "wip: a | b", "Bo", date, ""),
      row(
        "refs/remotes/origin/HEAD",
        "origin",
        " ",
        "",
        "abc1234",
        "initial commit",
        "Ana",
        date,
        "",
      ),
      row(
        "refs/remotes/origin/main",
        "origin/main",
        " ",
        "",
        "abc1234",
        "initial commit",
        "Ana",
        date,
        "",
      ),
      "",
    ].join("\n")

    expect(parseBranches(output)).toEqual([
      {
        name: "main",
        isCurrent: true,
        isRemote: false,
        upstream: "origin/main",
        commit: "abc1234",
        subject: "initial commit",
        author: "Ana",
        committedAt: date,
        ahead: 2,
        behind: 1,
      },
      {
        name: "topic",
        isCurrent: false,
        isRemote: false,
        upstream: null,
        commit: "def5678",
        subject: "wip: a | b",
        author: "Bo",
        committedAt: date,
        ahead: 0,
        behind: 0,
      },
      {
        name: "origin/main",
        isCurrent: false,
        isRemote: true,
        upstream: null,
        commit: "abc1234",
        subject: "initial commit",
        author: "Ana",
        committedAt: date,
        ahead: 0,
        behind: 0,
      },
    ])
  })
})

describe("parseWorktrees", () => {
  it("parses attribute blocks, including a detached worktree", () => {
    const output = [
      "worktree C:/code/repo",
      "HEAD 1111111111111111111111111111111111111111",
      "branch refs/heads/main",
      "",
      "worktree C:/Users/me/.humanity/worktrees/p/s",
      "HEAD 2222222222222222222222222222222222222222",
      "branch refs/heads/humanity/abc-fix",
      "",
      "worktree C:/tmp/detached",
      "HEAD 3333333333333333333333333333333333333333",
      "detached",
      "",
    ].join("\n")

    expect(parseWorktrees(output)).toEqual([
      { path: "C:/code/repo", head: "1".repeat(40), branch: "main" },
      {
        path: "C:/Users/me/.humanity/worktrees/p/s",
        head: "2".repeat(40),
        branch: "humanity/abc-fix",
      },
      { path: "C:/tmp/detached", head: "3".repeat(40), branch: undefined },
    ])
  })
})

describe("parseGitHubFullName", () => {
  it("understands https and ssh remotes", () => {
    expect(parseGitHubFullName("https://github.com/acme/widgets.git")).toBe("acme/widgets")
    expect(parseGitHubFullName("https://github.com/acme/widgets")).toBe("acme/widgets")
    expect(parseGitHubFullName("git@github.com:acme/widgets.git")).toBe("acme/widgets")
    expect(parseGitHubFullName("ssh://git@github.com/acme/my.repo.git")).toBe("acme/my.repo")
  })

  it("ignores other hosts and missing remotes", () => {
    expect(parseGitHubFullName("https://gitlab.com/acme/widgets.git")).toBeUndefined()
    expect(parseGitHubFullName(undefined)).toBeUndefined()
  })
})

describe("parseGitLabRemote", () => {
  const hosts = ["git.acme.dev:8443", "gitlab.com"]

  it("understands https and ssh remotes, subgroups included", () => {
    expect(parseGitLabRemote("https://gitlab.com/acme/widgets.git", hosts)).toEqual({
      host: "gitlab.com",
      fullPath: "acme/widgets",
    })
    expect(parseGitLabRemote("git@gitlab.com:acme/tools/widgets.git", hosts)).toEqual({
      host: "gitlab.com",
      fullPath: "acme/tools/widgets",
    })
    expect(parseGitLabRemote("https://oauth2@GitLab.com/acme/my.repo/", hosts)).toEqual({
      host: "gitlab.com",
      fullPath: "acme/my.repo",
    })
  })

  it("matches a self-hosted instance whatever port the remote uses", () => {
    const expected = { host: "git.acme.dev:8443", fullPath: "acme/widgets" }
    expect(parseGitLabRemote("https://git.acme.dev:8443/acme/widgets.git", hosts)).toEqual(expected)
    expect(parseGitLabRemote("ssh://git@git.acme.dev:2222/acme/widgets.git", hosts)).toEqual(
      expected,
    )
    expect(parseGitLabRemote("git@git.acme.dev:acme/widgets.git", hosts)).toEqual(expected)
  })

  it("ignores other hosts, local paths and missing remotes", () => {
    expect(parseGitLabRemote("https://github.com/acme/widgets.git", hosts)).toBeUndefined()
    expect(parseGitLabRemote("https://notgitlab.com/acme/widgets.git", hosts)).toBeUndefined()
    expect(parseGitLabRemote("C:\\code\\widgets", hosts)).toBeUndefined()
    expect(parseGitLabRemote("/home/me/widgets", hosts)).toBeUndefined()
    expect(parseGitLabRemote("https://gitlab.com/widgets", hosts)).toBeUndefined()
    expect(parseGitLabRemote(undefined, hosts)).toBeUndefined()
  })
})

describe("parseBlamePorcelain", () => {
  const first = "a".repeat(40)
  const second = "b".repeat(40)
  const output = [
    `${first} 1 1 2`,
    "author Ada",
    "author-mail <ada@example.com>",
    "author-time 1700000000",
    "summary Start the file",
    "filename a.ts",
    "\tline one",
    `${first} 2 2`,
    "\tline two",
    `${second} 3 3 1`,
    "author Not Committed Yet",
    "author-mail <not.committed.yet>",
    "author-time 1700000500",
    "summary Version of a.ts from a.ts",
    "filename a.ts",
    "\tline three",
    `${first} 4 4 1`,
    "\tline four",
    "",
  ].join("\n")

  it("groups consecutive lines of one commit into ranges", () => {
    expect(parseBlamePorcelain(output)).toEqual([
      {
        startLine: 1,
        lines: 2,
        sha: first,
        author: "Ada",
        authorEmail: "ada@example.com",
        time: 1700000000,
        summary: "Start the file",
      },
      {
        startLine: 3,
        lines: 1,
        sha: second,
        author: "Not Committed Yet",
        authorEmail: "not.committed.yet",
        time: 1700000500,
        summary: "Version of a.ts from a.ts",
      },
      {
        startLine: 4,
        lines: 1,
        sha: first,
        author: "Ada",
        authorEmail: "ada@example.com",
        time: 1700000000,
        summary: "Start the file",
      },
    ])
  })
})
