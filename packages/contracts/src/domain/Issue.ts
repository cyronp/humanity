import { Schema } from "effect"
import { codeFence } from "../text.ts"
import { Forge } from "./PullRequest.ts"

export const IssueState = Schema.Literals(["open", "closed"])
export type IssueState = typeof IssueState.Type

export const ForgeIssue = Schema.Struct({
  forge: Forge,
  number: Schema.Int,
  title: Schema.String,
  url: Schema.String,
  state: IssueState,
  author: Schema.String,
  labels: Schema.Array(Schema.String),
  commentCount: Schema.Int,
  updatedAt: Schema.String,
})
export type ForgeIssue = typeof ForgeIssue.Type

export const ForgeIssueComment = Schema.Struct({
  author: Schema.String,
  body: Schema.String,
  createdAt: Schema.String,
})
export type ForgeIssueComment = typeof ForgeIssueComment.Type

export const ForgeIssueDetail = Schema.Struct({
  issue: ForgeIssue,
  body: Schema.String,
  comments: Schema.Array(ForgeIssueComment),
})
export type ForgeIssueDetail = typeof ForgeIssueDetail.Type

export const IssueList = Schema.Struct({
  forge: Schema.NullOr(Forge),
  issues: Schema.Array(ForgeIssue),
  problem: Schema.NullOr(Schema.String),
})
export type IssueList = typeof IssueList.Type

export const CheckLog = Schema.Struct({
  name: Schema.String,
  url: Schema.NullOr(Schema.String),
  lines: Schema.Array(Schema.String),
  omitted: Schema.Int,
})
export type CheckLog = typeof CheckLog.Type

export const CHECK_LOG_LINES = 150

export const ISSUE_TEXT_LIMIT = 12_000

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[ -/]*[@-~]`, "g")
const GITHUB_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z ?/

export const cleanLogLines = (text: string): Array<string> =>
  text
    .replace(ANSI, "")
    .split(/\r?\n/)
    .map((line) => (line.split("\r").at(-1) ?? "").replace(GITHUB_TIMESTAMP, ""))

export const tailOfLog = (
  text: string,
  limit = CHECK_LOG_LINES,
): { readonly lines: ReadonlyArray<string>; readonly omitted: number } => {
  const lines = cleanLogLines(text)
  while (lines.length > 0 && lines.at(-1)?.trim() === "") lines.pop()
  const kept = lines.slice(Math.max(0, lines.length - limit))
  return { lines: kept, omitted: lines.length - kept.length }
}

const clip = (text: string, limit: number) =>
  text.length <= limit
    ? text
    : `${text.slice(0, limit)}\n[… ${text.length - limit} more characters]`

export const issueMessage = (detail: ForgeIssueDetail): string => {
  const { issue } = detail
  const parts = [
    `Issue #${issue.number}: ${issue.title}`,
    issue.url,
    detail.body.trim() === "" ? "(no description)" : detail.body.trim(),
    ...detail.comments.map(
      (comment) =>
        `Comment by ${comment.author} (${comment.createdAt.slice(0, 10)}):\n${comment.body.trim()}`,
    ),
  ]
  return clip(parts.join("\n\n"), ISSUE_TEXT_LIMIT)
}

export const checkLogMessage = (log: CheckLog): string => {
  const fence = codeFence(log.lines.join("\n"))
  return [
    `The check "${log.name}" failed${log.url === null ? "" : ` (${log.url})`}. The end of its log${log.omitted > 0 ? `, without the ${log.omitted} lines before` : ""}:`,
    `${fence}\n${log.lines.join("\n")}\n${fence}`,
  ].join("\n\n")
}
