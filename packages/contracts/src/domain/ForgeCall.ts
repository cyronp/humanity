import {
  FORGE_ASKS,
  type ForgeToolName,
  type ForgeWriteToolName,
  HUMANITY_MCP_SERVER,
  isForgeToolName,
  parseMcpToolName,
} from "./Policy.ts"

export interface ForgeCall {
  readonly tool: ForgeToolName
  readonly asks: string
  readonly doing: string
  readonly done: string
  readonly about: string | undefined
}

const fieldsOf = (input: unknown): Readonly<Record<string, unknown>> =>
  typeof input === "object" && input !== null ? (input as Readonly<Record<string, unknown>>) : {}

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined

export const forgeToolOf = (toolName: string): ForgeToolName | undefined => {
  const parsed = parseMcpToolName(toolName)
  if (parsed !== undefined) {
    return parsed.server === HUMANITY_MCP_SERVER && isForgeToolName(parsed.tool)
      ? parsed.tool
      : undefined
  }
  return (Object.keys(FORGE_ASKS) as ReadonlyArray<ForgeWriteToolName>).find(
    (tool) => FORGE_ASKS[tool] === toolName,
  )
}

type Words = readonly [asks: string, doing: string, done: string]

const wordsOf = (tool: ForgeToolName, fields: Readonly<Record<string, unknown>>): Words => {
  const number = typeof fields["number"] === "number" ? fields["number"] : undefined
  const pull = number === undefined ? "the pull request" : `pull request ${number}`
  const issue = number === undefined ? "the issue" : `issue ${number}`
  const on = (ask: string, doing: string, done: string, what: string): Words => [
    `${ask} ${what}`,
    `${doing} ${what}`,
    `${done} ${what}`,
  ]
  switch (tool) {
    case "pr_status":
      return on("Read", "Reading", "Read", "the pull request's status")
    case "pr_comments":
      return on("Read", "Reading", "Read", "the pull request's comments")
    case "ci_logs":
      return on("Read", "Reading", "Read", "the CI log")
    case "pr_list":
      return on("List", "Listing", "Listed", "the pull requests")
    case "pr_read":
      return on("Read", "Reading", "Read", pull)
    case "pr_watch":
      return on(
        "Wait",
        "Waiting",
        "Waited",
        fields["until"] === "comments"
          ? "for a comment on the pull request"
          : fields["until"] === "merged"
            ? "for the pull request to be merged"
            : fields["until"] === "passed"
              ? "for the pull request's checks to pass"
              : "for the pull request's checks",
      )
    case "pr_create":
      return on(
        "Open",
        "Opening",
        "Opened",
        fields["draft"] === true ? "a draft pull request" : "a pull request",
      )
    case "pr_update":
      return fields["state"] === "closed"
        ? on("Close", "Closing", "Closed", pull)
        : fields["state"] === "open"
          ? on("Reopen", "Reopening", "Reopened", pull)
          : fields["draft"] === false
            ? [`Mark ${pull} ready`, `Marking ${pull} ready`, `Marked ${pull} ready`]
            : fields["draft"] === true
              ? [`Make ${pull} a draft`, `Making ${pull} a draft`, `Made ${pull} a draft`]
              : on("Change", "Changing", "Changed", pull)
    case "pr_comment":
      return on("Comment on", "Commenting on", "Commented on", pull)
    case "pr_review":
      return fields["verdict"] === "approve"
        ? on("Approve", "Approving", "Approved", pull)
        : fields["verdict"] === "request_changes"
          ? on("Request changes on", "Requesting changes on", "Requested changes on", pull)
          : on("Review", "Reviewing", "Reviewed", pull)
    case "pr_merge":
      return on("Merge", "Merging", "Merged", pull)
    case "ci_rerun":
      return on("Run", "Running", "Ran", "CI checks again")
    case "issue_list":
      return on("List", "Listing", "Listed", "the issues")
    case "issue_read":
      return on("Read", "Reading", "Read", issue)
    case "issue_create":
      return on("Open", "Opening", "Opened", "an issue")
    case "issue_comment":
      return on("Comment on", "Commenting on", "Commented on", issue)
    case "issue_set_state":
      return fields["state"] === "open"
        ? on("Reopen", "Reopening", "Reopened", issue)
        : on("Close", "Closing", "Closed", issue)
  }
}

const aboutOf = (
  tool: ForgeToolName,
  fields: Readonly<Record<string, unknown>>,
): string | undefined => {
  if (tool === "ci_rerun") {
    const checks = fields["checks"]
    return Array.isArray(checks) ? checks.join(", ") : text(fields["check_name"])
  }
  if (tool === "ci_logs") return text(fields["check_name"])
  return text(fields["current"]) ?? text(fields["title"])
}

export const forgeCall = (toolName: string, input: unknown): ForgeCall | undefined => {
  const tool = forgeToolOf(toolName)
  if (tool === undefined) return undefined
  const fields = fieldsOf(input)
  const [asks, doing, done] = wordsOf(tool, fields)
  return { tool, asks, doing, done, about: aboutOf(tool, fields) }
}
