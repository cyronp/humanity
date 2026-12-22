import {
  type CheckToolName,
  type ForgeToolName,
  HUMANITY_MCP_SERVER,
  isCheckToolName,
  isForgeToolName,
  parseMcpToolName,
} from "@humanity/contracts"
import { cn } from "cn"
import {
  CircleAlert,
  CircleCheck,
  CircleHelp,
  GitPullRequest,
  KeyRound,
  ListChecks,
  MessageSquareText,
  ScrollText,
} from "lucide-react"
import { TerminalOutput } from "../CodeBlock.tsx"
import { stringField } from "../inputs.ts"
import type { ToolCallProps, ToolRenderer } from "../registry.ts"
import { DetailSection, Line } from "./common.tsx"

type VerifyTool = CheckToolName | ForgeToolName

const toolOf = (toolName: string): VerifyTool | undefined => {
  const parsed = parseMcpToolName(toolName)
  if (parsed?.server !== HUMANITY_MCP_SERVER) return undefined
  return isCheckToolName(parsed.tool) || isForgeToolName(parsed.tool) ? parsed.tool : undefined
}

export interface SuiteLine {
  readonly suite: string
  readonly outcome: "passed" | "failed" | "other"
  readonly detail: string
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
        detail: rest.trim(),
      } as const,
    ]
  })

function SuiteBadges({ lines }: { readonly lines: ReadonlyArray<SuiteLine> }) {
  return (
    <span className="flex min-w-0 items-center gap-1 self-center">
      {lines.map((line) => {
        const Icon =
          line.outcome === "passed"
            ? CircleCheck
            : line.outcome === "failed"
              ? CircleAlert
              : CircleHelp
        return (
          <span
            key={line.suite}
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded px-1 font-mono text-xs",
              line.outcome === "passed" && "bg-success/10 text-success",
              line.outcome === "failed" && "bg-destructive/10 text-destructive",
              line.outcome === "other" && "bg-warning/15 text-warning",
            )}
          >
            <Icon className="size-2.5" />
            {line.suite}
          </span>
        )
      })}
    </span>
  )
}

const firstLine = (text: string) => text.split("\n")[0] ?? ""

function Summary({ toolName, input, call }: ToolCallProps) {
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
      return <Line verb={toolName} />
  }
}

function Icon({ toolName }: ToolCallProps) {
  switch (toolOf(toolName)) {
    case "scan_secrets":
      return <KeyRound />
    case "pr_status":
      return <GitPullRequest />
    case "pr_comments":
      return <MessageSquareText />
    case "ci_logs":
      return <ScrollText />
    default:
      return <ListChecks />
  }
}

function Detail({ call }: ToolCallProps) {
  const output = call?.output
  if (output == null) return null
  return (
    <DetailSection label={output.isError ? "Result (something failed)" : "Result"}>
      <TerminalOutput
        text={output.content}
        {...(output.isError ? { className: "border-destructive/40" } : {})}
      />
    </DetailSection>
  )
}

export const verifyRenderer: ToolRenderer = {
  name: "Checks and forge",
  match: (toolName) => toolOf(toolName) !== undefined,
  Icon,
  Summary,
  Detail,
}
