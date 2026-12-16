import { codeFence, plural } from "../text.ts"

export interface ConsoleIssue {
  readonly kind: "console"
  readonly id: number
  readonly at: string
  readonly message: string
  readonly source: string
  readonly line: number
}

export interface NetworkIssue {
  readonly kind: "network"
  readonly id: number
  readonly at: string
  readonly method: string
  readonly url: string
  readonly status: number | null
  readonly errorText: string
  readonly durationMs: number | null
}

export type PageIssue = ConsoleIssue | NetworkIssue

export type NewPageIssue = Omit<ConsoleIssue, "id"> | Omit<NetworkIssue, "id">

export type PageIssueFilter = "all" | "console" | "network"

export const PAGE_ISSUE_FILTERS: ReadonlyArray<PageIssueFilter> = ["all", "console", "network"]

export const MAX_PAGE_ISSUES = 100

export const PAGE_ISSUES_IN_MESSAGE = 20

const MAX_ISSUE_LENGTH = 2_000

const cut = (text: string) =>
  text.length > MAX_ISSUE_LENGTH ? `${text.slice(0, MAX_ISSUE_LENGTH)}…` : text

export const addPageIssue = (
  issues: ReadonlyArray<PageIssue>,
  issue: NewPageIssue,
): ReadonlyArray<PageIssue> => {
  const id = (issues.at(-1)?.id ?? 0) + 1
  const trimmed: PageIssue =
    issue.kind === "console"
      ? { ...issue, id, message: cut(issue.message) }
      : { ...issue, id, url: cut(issue.url), errorText: cut(issue.errorText) }
  return [...issues, trimmed].slice(-MAX_PAGE_ISSUES)
}

export const filterPageIssues = (
  issues: ReadonlyArray<PageIssue>,
  filter: PageIssueFilter,
): ReadonlyArray<PageIssue> =>
  filter === "all" ? issues : issues.filter((issue) => issue.kind === filter)

export const isFailedResponse = (status: number | null): boolean => status === null || status >= 400

const where = (issue: ConsoleIssue) =>
  issue.source === "" ? "" : ` (${issue.source}${issue.line > 0 ? `:${issue.line}` : ""})`

export const issueHeadline = (issue: PageIssue): string =>
  issue.kind === "console"
    ? (issue.message.split("\n", 1)[0] ?? "")
    : `${issue.method} ${issue.url} ${issue.status === null ? "failed" : issue.status}`

export const describePageIssue = (issue: PageIssue): string => {
  if (issue.kind === "console") return `[console] ${issue.message}${where(issue)}`
  const outcome =
    issue.status === null
      ? `failed${issue.errorText === "" ? "" : `: ${issue.errorText}`}`
      : `${issue.status}${issue.errorText === "" ? "" : ` ${issue.errorText}`}`
  const time = issue.durationMs === null ? "" : ` in ${Math.round(issue.durationMs)}ms`
  return `[network] ${issue.method} ${issue.url} ${outcome}${time}`
}

export const pageIssuesMessage = (url: string, issues: ReadonlyArray<PageIssue>): string => {
  const shown = issues.slice(-PAGE_ISSUES_IN_MESSAGE)
  const body = shown.map(describePageIssue).join("\n")
  const fence = codeFence(body)
  const omitted =
    issues.length > shown.length ? ` (the last ${shown.length} of ${issues.length})` : ""
  const consoles = issues.filter((issue) => issue.kind === "console").length
  const requests = issues.length - consoles
  const what = [
    consoles > 0 ? `${plural(consoles, "console error")}` : undefined,
    requests > 0 ? `${plural(requests, "failed request")}` : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(" and ")
  return [`The page at ${url} had ${what}${omitted}:`, `${fence}text`, body, fence].join("\n")
}
