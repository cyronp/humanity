import type { Branch, RepoStatus, StatusEntry, StatusEntryKind } from "@humanity/contracts"

export const FIELD = "\u001f"

export const BRANCH_FORMAT = [
  "%(refname)",
  "%(refname:short)",
  "%(HEAD)",
  "%(upstream:short)",
  "%(objectname:short)",
  "%(contents:subject)",
  "%(authorname)",
  "%(committerdate:iso-strict)",
  "%(upstream:track,nobracket)",
].join(FIELD)

export const RECORD = ""

export interface LoggedCommit {
  readonly hash: string
  readonly shortHash: string
  readonly subject: string
  readonly author: string
  readonly authorEmail: string
  readonly committedAt: string
  readonly files: number
  readonly insertions: number
  readonly deletions: number
}

export const LOG_FORMAT = RECORD + ["%H", "%h", "%s", "%an", "%ae", "%cI"].join(FIELD)

const NUMSTAT = /^(\d+|-)\t(\d+|-)\t/

export const parseLog = (output: string): Array<LoggedCommit> =>
  output
    .split(RECORD)
    .filter((record) => record.trim() !== "")
    .map((record) => {
      const [fields = "", ...stats] = record.split("\n")
      const [
        hash = "",
        shortHash = "",
        subject = "",
        author = "",
        authorEmail = "",
        committedAt = "",
      ] = fields.split(FIELD)
      let files = 0
      let insertions = 0
      let deletions = 0
      for (const line of stats) {
        const match = NUMSTAT.exec(line)
        if (match === null) continue
        files++
        insertions += match[1] === "-" ? 0 : Number(match[1])
        deletions += match[2] === "-" ? 0 : Number(match[2])
      }
      return {
        hash,
        shortHash,
        subject,
        author,
        authorEmail,
        committedAt,
        files,
        insertions,
        deletions,
      }
    })

const trackCount = (track: string, word: "ahead" | "behind") =>
  Number(new RegExp(`${word} (\\d+)`).exec(track)?.[1] ?? 0)

export const parseBranches = (output: string): Array<Branch> =>
  output
    .split("\n")
    .filter((line) => line.trim() !== "")
    .flatMap((line): Array<Branch> => {
      const [
        refname = "",
        name = "",
        head = "",
        upstream = "",
        commit = "",
        subject = "",
        author = "",
        committedAt = "",
        track = "",
      ] = line.split(FIELD)
      if (refname.endsWith("/HEAD") || name === "" || name.startsWith("(")) return []
      return [
        {
          name,
          isCurrent: head === "*",
          isRemote: refname.startsWith("refs/remotes/"),
          upstream: upstream === "" ? null : upstream,
          commit,
          subject,
          author,
          committedAt,
          ahead: trackCount(track, "ahead"),
          behind: trackCount(track, "behind"),
        },
      ]
    })

const tracksItsOwnName = (branch: string, upstream: string | undefined) =>
  upstream?.replace(/^refs\/remotes\/[^/]+\//, "") === branch

export const parsePushedBranches = (
  output: string,
  branches: ReadonlyArray<string>,
): ReadonlySet<string> => {
  const refs = new Map(
    output
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => {
        const [name = "", upstream = ""] = line.split("\t")
        return [name, upstream] as const
      }),
  )
  return new Set(
    branches.filter(
      (branch) =>
        refs.has(`refs/remotes/origin/${branch}`) ||
        tracksItsOwnName(branch, refs.get(`refs/heads/${branch}`)),
    ),
  )
}

const kindFromCodes = (index: string, worktree: string): StatusEntryKind => {
  const codes = index + worktree
  if (codes.includes("R")) return "renamed"
  if (codes.includes("C")) return "copied"
  if (codes.includes("A")) return "added"
  if (codes.includes("D")) return "deleted"
  if (codes.includes("T")) return "type_changed"
  return "modified"
}

export const parseStatus = (output: string): RepoStatus => {
  let branch: string | null = null
  let upstream: string | null = null
  let ahead = 0
  let behind = 0
  const entries: Array<StatusEntry> = []

  const records = output.split("\0")
  for (let i = 0; i < records.length; i++) {
    const record = records[i] ?? ""
    if (record === "") continue

    if (record.startsWith("# ")) {
      const [, key = "", ...rest] = record.split(" ")
      const value = rest.join(" ")
      if (key === "branch.head") branch = value === "(detached)" ? null : value
      else if (key === "branch.upstream") upstream = value
      else if (key === "branch.ab") {
        const match = /^\+(\d+) -(\d+)$/.exec(value)
        if (match) {
          ahead = Number(match[1])
          behind = Number(match[2])
        }
      }
      continue
    }

    const type = record[0]
    if (type === "?") {
      entries.push({ path: record.slice(2), kind: "untracked", staged: false, unstaged: true })
    } else if (type === "1" || type === "2") {
      const fieldsBeforePath = type === "1" ? 8 : 9
      const parts = record.split(" ")
      const xy = parts[1] ?? ".."
      const index = xy[0] ?? "."
      const worktree = xy[1] ?? "."
      const path = parts.slice(fieldsBeforePath).join(" ")
      const previousPath = type === "2" ? records[++i] : undefined
      entries.push({
        path,
        ...(previousPath ? { previousPath } : {}),
        kind: kindFromCodes(index, worktree),
        staged: index !== ".",
        unstaged: worktree !== ".",
      })
    } else if (type === "u") {
      entries.push({
        path: record.split(" ").slice(10).join(" "),
        kind: "conflicted",
        staged: false,
        unstaged: true,
      })
    }
  }

  return { branch, upstream, ahead, behind, entries }
}

export interface Worktree {
  readonly path: string
  readonly head: string | undefined
  readonly branch: string | undefined
}

export const parseWorktrees = (output: string): Array<Worktree> =>
  output
    .split(/\r?\n\r?\n/)
    .map((block) => block.trim())
    .filter((block) => block !== "")
    .flatMap((block): Array<Worktree> => {
      const attributes = new Map(
        block.split(/\r?\n/).map((line) => {
          const space = line.indexOf(" ")
          return space === -1 ? [line, ""] : [line.slice(0, space), line.slice(space + 1)]
        }),
      )
      const path = attributes.get("worktree")
      if (path === undefined) return []
      return [
        {
          path,
          head: attributes.get("HEAD"),
          branch: attributes.get("branch")?.replace(/^refs\/heads\//, ""),
        },
      ]
    })

export interface ParsedBlameRange {
  readonly startLine: number
  readonly lines: number
  readonly sha: string
  readonly author: string
  readonly authorEmail: string
  readonly time: number
  readonly summary: string
}

const NO_BLAME_INFO = { author: "", authorEmail: "", time: 0, summary: "" }

export const parseBlamePorcelain = (output: string): ReadonlyArray<ParsedBlameRange> => {
  const commits = new Map<
    string,
    { author: string; authorEmail: string; time: number; summary: string }
  >()
  const ranges: Array<ParsedBlameRange> = []
  let current: { sha: string; line: number } | undefined
  for (const row of output.split("\n")) {
    if (row.startsWith("\t")) {
      if (current === undefined) continue
      const info = commits.get(current.sha) ?? NO_BLAME_INFO
      const last = ranges.at(-1)
      if (
        last !== undefined &&
        last.sha === current.sha &&
        last.startLine + last.lines === current.line
      ) {
        ranges[ranges.length - 1] = { ...last, lines: last.lines + 1 }
      } else {
        ranges.push({ startLine: current.line, lines: 1, sha: current.sha, ...info })
      }
      current = undefined
      continue
    }
    const header = /^([0-9a-f]{40}) \d+ (\d+)(?: \d+)?$/.exec(row)
    if (header !== null) {
      const sha = header[1] as string
      current = { sha, line: Number(header[2]) }
      if (!commits.has(sha)) commits.set(sha, { ...NO_BLAME_INFO })
      continue
    }
    if (current === undefined) continue
    const info = commits.get(current.sha)
    if (info === undefined) continue
    const space = row.indexOf(" ")
    const key = space === -1 ? row : row.slice(0, space)
    const value = space === -1 ? "" : row.slice(space + 1)
    if (key === "author") info.author = value
    else if (key === "author-mail") info.authorEmail = value.replace(/^<|>$/g, "")
    else if (key === "author-time") info.time = Number(value)
    else if (key === "summary") info.summary = value
  }
  return ranges
}
