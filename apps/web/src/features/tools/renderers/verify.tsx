import {
  type CheckToolName,
  type ForgeToolName,
  forgeCall,
  HUMANITY_MCP_SERVER,
  isCheckToolName,
  isForgeToolName,
  parseMcpToolName,
} from "@humanity/contracts"
import { cn } from "cn"
import {
  CircleAlert,
  CircleCheck,
  CircleDot,
  CircleHelp,
  Clock,
  GitMerge,
  GitPullRequest,
  KeyRound,
  ListChecks,
  MessageSquareText,
  RotateCw,
  ScrollText,
} from "lucide-react"
import { TerminalOutput } from "../CodeBlock.tsx"
import { numberField, stringField } from "../inputs.ts"
import { said, type ToolCallProps, type ToolRenderer } from "../registry.ts"
import { Line } from "./common.tsx"

type VerifyTool = CheckToolName | ForgeToolName

const toolOf = (toolName: string): VerifyTool | undefined => {
  const parsed = parseMcpToolName(toolName)
  if (parsed?.server !== HUMANITY_MCP_SERVER) return undefined
  return isCheckToolName(parsed.tool) || isForgeToolName(parsed.tool) ? parsed.tool : undefined
}

export const forgeSubjectOf = (output: string): string | undefined => {
  const [, reference, title] = /([#!]\d+) "(.*?)" · /.exec(output.split("\n")[0] ?? "") ?? []
  return reference === undefined ? undefined : `${reference} ${title ?? ""}`.trim()
}

const forgeCount = (output: string): string => {
  const lines = output.split("\n").filter((line) => /^[#!]\d+ /.test(line)).length
  const more = Number(/^and (\d+) more$/m.exec(output)?.[1] ?? 0)
  return lines + more === 0 ? "none" : String(lines + more)
}

function ForgeSummary({ toolName, input, call, state }: ToolCallProps) {
  const forge = forgeCall(toolName, input)
  if (forge === undefined) return <Line verb={toolName} />
  const output = call?.output?.isError === false ? call.output.content : undefined
  const verb = said(state, { doing: forge.doing, done: forge.done, asked: forge.asks })
  if (forge.tool === "pr_list" || forge.tool === "issue_list") {
    return (
      <Line verb={verb}>
        {output !== undefined && (
          <span className="text-muted-foreground">· {forgeCount(output)}</span>
        )}
      </Line>
    )
  }
  const subject = output === undefined ? undefined : forgeSubjectOf(output)
  const numbered = numberField(input, "number") !== undefined
  const about = (numbered ? subject?.replace(/^[#!]\d+ /, "") : subject) ?? forge.about
  return <Line verb={verb}>{about !== undefined && <span className="truncate">{about}</span>}</Line>
}

export interface SuiteLine {
  readonly suite: string
  readonly outcome: "passed" | "failed" | "other"
  readonly time: string | undefined
}

export const suiteLinesOf = (output: string): ReadonlyArray<SuiteLine> =>
  output.split("\n").flatMap((line) => {
    const match = /^(\S+) (passed|failed|still running|ran without)(.*?)(?:: `.*`)?$/.exec(line)
    if (match === null) return []
    const [, suite = "", verb, rest = ""] = match
    return [
      {
        suite,
        outcome: verb === "passed" ? "passed" : verb === "failed" ? "failed" : "other",
        time: /\bin (\S+)$/.exec(rest)?.[1],
      } as const,
    ]
  })

function SuiteBadges({ lines }: { readonly lines: ReadonlyArray<SuiteLine> }) {
  return (
    <span className="flex min-w-0 items-center gap-2 self-center">
      {lines.map((line) => {
        const Icon =
          line.outcome === "passed"
            ? CircleCheck
            : line.outcome === "failed"
              ? CircleAlert
              : CircleHelp
        return (
          <span key={line.suite} className="inline-flex shrink-0 items-center gap-1.5 text-xs">
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded px-1 font-mono",
                line.outcome === "passed" && "bg-success/10 text-success",
                line.outcome === "failed" && "bg-destructive/10 text-destructive",
                line.outcome === "other" && "bg-warning/15 text-warning",
              )}
            >
              <Icon className="size-2.5" />
              {line.suite}
            </span>
            {line.time !== undefined && (
              <span className="text-muted-foreground tabular-nums">{line.time}</span>
            )}
          </span>
        )
      })}
    </span>
  )
}

const firstLine = (text: string) => text.split("\n")[0] ?? ""

function Summary(props: ToolCallProps) {
  const { toolName, input, call } = props
  const output = call?.output?.content ?? ""
  const done = call?.output != null
  switch (toolOf(toolName)) {
    case "run_checks": {
      const suite = stringField(input, "suite")
      const lines = suiteLinesOf(output)
      return (
        <Line verb={done ? "Ran" : "Running"}>
          {lines.length > 0 ? (
            <SuiteBadges lines={lines} />
          ) : (
            <span className="shrink-0">{suite === undefined ? "the checks" : suite}</span>
          )}
        </Line>
      )
    }
    case "scan_secrets": {
      const scope = stringField(input, "scope") === "unpushed" ? "unpushed commits" : "changes"
      const found = /^(\d+) possible secrets?/.exec(output)?.[1]
      return (
        <Line verb={`Scanned the ${scope} for secrets`}>
          {done &&
            (found === undefined ? (
              <span className="text-muted-foreground">· none found</span>
            ) : (
              <span className="shrink-0 rounded bg-destructive/10 px-1 font-mono text-xs text-destructive">
                {found} found
              </span>
            ))}
        </Line>
      )
    }
    case "pr_status":
      return (
        <Line verb="Read the pull request">
          {done && <span className="truncate font-mono text-xs">{firstLine(output)}</span>}
        </Line>
      )
    case "pr_comments": {
      const count = /^(\d+) comments/.exec(output)?.[1]
      return (
        <Line verb="Read the review comments">
          {done && <span className="text-muted-foreground">· {count ?? "none"}</span>}
        </Line>
      )
    }
    case "ci_logs":
      return (
        <Line verb="Read the CI log of">
          <span className="truncate font-mono text-xs">
            {stringField(input, "check_name") ?? "the failed check"}
          </span>
        </Line>
      )
    default:
      return <ForgeSummary {...props} />
  }
}

function Icon({ toolName }: ToolCallProps) {
  switch (toolOf(toolName)) {
    case "scan_secrets":
      return <KeyRound />
    case "pr_status":
    case "pr_list":
    case "pr_read":
    case "pr_create":
    case "pr_update":
      return <GitPullRequest />
    case "pr_comments":
    case "pr_comment":
    case "pr_review":
    case "issue_comment":
      return <MessageSquareText />
    case "pr_merge":
      return <GitMerge />
    case "pr_watch":
      return <Clock />
    case "ci_rerun":
      return <RotateCw />
    case "issue_list":
    case "issue_read":
    case "issue_create":
    case "issue_set_state":
      return <CircleDot />
    case "ci_logs":
      return <ScrollText />
    default:
      return <ListChecks />
  }
}

function Detail({ toolName, call }: ToolCallProps) {
  const output = call?.output
  if (output == null) return null
  return (
    <TerminalOutput
      text={output.content}
      {...(output.isError &&
        toolOf(toolName) !== "run_checks" && { className: "text-destructive" })}
    />
  )
}

const saysMore = ({ toolName, call }: ToolCallProps) => {
  if (toolOf(toolName) !== "run_checks" || call?.output == null || call.output.isError) return true
  const lines = suiteLinesOf(call.output.content)
  return lines.length === 0 || lines.some((line) => line.outcome !== "passed")
}

export const verifyRenderer: ToolRenderer = {
  name: "Checks and forge",
  match: (toolName) => toolOf(toolName) !== undefined,
  Icon,
  Summary,
  Detail,
  hasDetail: saysMore,
}
