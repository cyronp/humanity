import { Schema } from "effect"
import {
  AUTO_TOOLS,
  FORGE_ASKS,
  isForgeAskName,
  isShellTool,
  parseMcpToolName,
  POWERSHELL_TOOL,
} from "./Policy.ts"
import type { MessageContent } from "./Session.ts"

export const RuleAction = Schema.Literals(["allow", "ask", "deny"])
export type RuleAction = typeof RuleAction.Type

export const RuleKind = Schema.Literals(["command", "mcp"])
export type RuleKind = typeof RuleKind.Type

export const MAX_PERMISSION_RULES = 100

export const MAX_RULE_PATTERN_LENGTH = 200

export const isRulePattern = (pattern: string): boolean =>
  pattern.trim() !== "" &&
  pattern.length <= MAX_RULE_PATTERN_LENGTH &&
  !/[\r\n]/.test(pattern) &&
  pattern.replaceAll("*", "").trim() !== ""

export const PermissionRule = Schema.Struct({
  action: RuleAction,
  kind: RuleKind,
  pattern: Schema.String.check(Schema.makeFilter(isRulePattern)),
})
export type PermissionRule = typeof PermissionRule.Type

export const PermissionRules = Schema.Array(PermissionRule).check(
  Schema.isMaxLength(MAX_PERMISSION_RULES),
)

export const RULE_ACTION_LABELS: Readonly<Record<RuleAction, string>> = {
  allow: "Allow",
  ask: "Ask",
  deny: "Deny",
}

const collapse = (text: string) => text.trim().replace(/\s+/g, " ")

const globRegex = (pattern: string, ignoreCase: boolean) =>
  new RegExp(
    `^${collapse(pattern)
      .split("*")
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*")}$`,
    ignoreCase ? "i" : "",
  )

export const matchesRulePattern = (pattern: string, text: string, ignoreCase = false): boolean =>
  globRegex(pattern, ignoreCase).test(collapse(text))

const SHELL_SYNTAX = /[;&|`$<>\n\r(){}]/

export const commandSegments = (command: string): ReadonlyArray<string> =>
  command
    .split(/&&|\|\||[;|&\n\r]|\$\(|`|\(|\)/)
    .map(collapse)
    .filter((segment) => segment !== "")

export const isSimpleCommand = (command: string): boolean =>
  collapse(command) !== "" && !SHELL_SYNTAX.test(command)

export const commandOf = (input: unknown): string | undefined =>
  typeof input === "object" &&
  input !== null &&
  "command" in input &&
  typeof (input as { readonly command: unknown }).command === "string"
    ? (input as { readonly command: string }).command
    : undefined

export interface RuleMatch {
  readonly action: RuleAction
  readonly rule: PermissionRule
}

const firstMatch = (
  rules: ReadonlyArray<PermissionRule>,
  kind: RuleKind,
  text: string,
  ignoreCase = false,
): PermissionRule | undefined =>
  rules.find(
    (rule) =>
      rule.kind === kind &&
      matchesRulePattern(rule.pattern, text, ignoreCase && rule.action !== "allow"),
  )

const STRENGTH: Readonly<Record<RuleAction, number>> = { allow: 0, ask: 1, deny: 2 }

const fieldOf = (input: unknown, key: string): string => {
  const value =
    typeof input === "object" && input !== null
      ? (input as Readonly<Record<string, unknown>>)[key]
      : undefined
  return typeof value === "string" || typeof value === "number" ? String(value) : ""
}

export const sameAsCommands = (toolName: string, input: unknown): ReadonlyArray<string> => {
  if (!isForgeAskName(toolName)) return []
  const number = fieldOf(input, "number")
  const both = (rest: string) => [`gh pr ${rest}`, `glab mr ${rest}`]
  const issue = (rest: string) => [`gh issue ${rest}`, `glab issue ${rest}`]
  switch (toolName) {
    case FORGE_ASKS.pr_create:
      return [
        "git push",
        `git push origin ${fieldOf(input, "head")}`,
        `git push -u origin ${fieldOf(input, "head")}`,
        ...both("create"),
      ]
    case FORGE_ASKS.pr_update:
      return [
        ...both(`edit ${number}`),
        ...both(`update ${number}`),
        ...both(`ready ${number}`),
        ...both(`close ${number}`),
        ...both(`reopen ${number}`),
      ]
    case FORGE_ASKS.pr_comment:
      return [...both(`comment ${number}`), ...both(`note ${number}`)]
    case FORGE_ASKS.pr_review:
      return [...both(`review ${number}`), ...both(`approve ${number}`)]
    case FORGE_ASKS.pr_merge:
      return both(`merge ${number}`)
    case FORGE_ASKS.ci_rerun:
      return ["gh run rerun", "glab ci retry"]
    case FORGE_ASKS.issue_create:
      return issue("create")
    case FORGE_ASKS.issue_comment:
      return [...issue(`comment ${number}`), ...issue(`note ${number}`)]
    case FORGE_ASKS.issue_set_state:
      return [...issue(`close ${number}`), ...issue(`reopen ${number}`)]
  }
}

// By name, not by server: another server could name its tools as if they were Humanity's.
const isOtherServersTool = (toolName: string) =>
  parseMcpToolName(toolName) !== undefined && !AUTO_TOOLS.includes(toolName)

export const ruleFor = (
  rules: ReadonlyArray<PermissionRule>,
  toolName: string,
  input: unknown,
): RuleMatch | undefined => {
  if (rules.length === 0) return undefined
  if (isShellTool(toolName)) {
    const command = commandOf(input)
    if (command === undefined || collapse(command) === "") return undefined
    const simple = isSimpleCommand(command)
    const matched = [command, ...(simple ? [] : commandSegments(command))]
      .map((text) => firstMatch(rules, "command", text, toolName === POWERSHELL_TOOL))
      .filter((rule): rule is PermissionRule => rule !== undefined)
      .filter((rule) => simple || rule.action !== "allow")
    const strongest = matched.reduce<PermissionRule | undefined>(
      (best, rule) =>
        best === undefined || STRENGTH[rule.action] > STRENGTH[best.action] ? rule : best,
      undefined,
    )
    return strongest === undefined ? undefined : { action: strongest.action, rule: strongest }
  }
  const same = sameAsCommands(toolName, input)
    .map((command) =>
      firstMatch(
        rules.filter((rule) => rule.action !== "allow"),
        "command",
        command,
      ),
    )
    .filter((rule) => rule !== undefined)
  const strictest = same.find((rule) => rule.action === "deny") ?? same[0]
  if (strictest !== undefined) return { action: strictest.action, rule: strictest }
  if (!isOtherServersTool(toolName)) return undefined
  const rule = firstMatch(rules, "mcp", toolName)
  return rule === undefined ? undefined : { action: rule.action, rule }
}

export const suggestedRule = (toolName: string, input: unknown): PermissionRule | undefined => {
  if (isShellTool(toolName)) {
    const command = commandOf(input)
    if (command === undefined || !isSimpleCommand(command)) return undefined
    const words = collapse(command).split(" ")
    const head = words[0]
    if (head === undefined || head.includes("*")) return undefined
    const second = words[1]
    const stem =
      second !== undefined && !second.startsWith("-") && !second.includes("*") && words.length > 1
        ? `${head} ${second}`
        : head
    return { action: "allow", kind: "command", pattern: `${stem}*` }
  }
  if (!isOtherServersTool(toolName)) return undefined
  return { action: "allow", kind: "mcp", pattern: toolName }
}

export const sameRule = (a: PermissionRule, b: PermissionRule): boolean =>
  a.action === b.action && a.kind === b.kind && collapse(a.pattern) === collapse(b.pattern)

export const SpendCaps = Schema.Struct({
  threadUsd: Schema.NullOr(Schema.Number.check(Schema.isGreaterThan(0))),
  dailyUsd: Schema.NullOr(Schema.Number.check(Schema.isGreaterThan(0))),
  threadTokens: Schema.NullOr(Schema.Int.check(Schema.isGreaterThan(0))),
  dailyTokens: Schema.NullOr(Schema.Int.check(Schema.isGreaterThan(0))),
})
export type SpendCaps = typeof SpendCaps.Type

export const NO_SPEND_CAPS: SpendCaps = {
  threadUsd: null,
  dailyUsd: null,
  threadTokens: null,
  dailyTokens: null,
}

export const BudgetScope = Schema.Literals(["thread", "day"])
export type BudgetScope = typeof BudgetScope.Type

export const BudgetUnit = Schema.Literals(["usd", "tokens"])
export type BudgetUnit = typeof BudgetUnit.Type

export const BudgetStatus = Schema.Struct({
  scope: BudgetScope,
  unit: BudgetUnit,
  spent: Schema.Number,
  cap: Schema.Number,
})
export type BudgetStatus = typeof BudgetStatus.Type

export interface Spend {
  readonly usd: number
  readonly tokens: number
}

export const budgetReached = (
  caps: SpendCaps,
  spend: { readonly thread: Spend; readonly day: Spend },
): BudgetStatus | undefined => {
  const checks: ReadonlyArray<readonly [BudgetScope, BudgetUnit, number | null, number]> = [
    ["thread", "usd", caps.threadUsd, spend.thread.usd],
    ["thread", "tokens", caps.threadTokens, spend.thread.tokens],
    ["day", "usd", caps.dailyUsd, spend.day.usd],
    ["day", "tokens", caps.dailyTokens, spend.day.tokens],
  ]
  for (const [scope, unit, cap, spent] of checks) {
    if (cap !== null && spent >= cap) return { scope, unit, spent, cap }
  }
  return undefined
}

export const raisedCap = (status: BudgetStatus): number =>
  status.unit === "usd"
    ? Math.ceil(Math.max(status.spent, status.cap) * 1.5)
    : Math.ceil((Math.max(status.spent, status.cap) * 1.5) / 1000) * 1000

export const withRaisedCap = (caps: SpendCaps, status: BudgetStatus, cap: number): SpendCaps => {
  const key =
    status.scope === "thread"
      ? status.unit === "usd"
        ? "threadUsd"
        : "threadTokens"
      : status.unit === "usd"
        ? "dailyUsd"
        : "dailyTokens"
  return { ...caps, [key]: cap }
}

export const formatBudget = (unit: BudgetUnit, amount: number): string =>
  unit === "usd"
    ? `$${amount.toFixed(2)}`
    : amount >= 1_000_000
      ? `${(amount / 1_000_000).toFixed(1)}M tokens`
      : amount >= 1000
        ? `${Math.round(amount / 1000)}k tokens`
        : `${amount} tokens`

const BUDGET_PAUSE = "Paused before the next turn: "

export const budgetPause = (reason: string): string => `${BUDGET_PAUSE}${reason}`

export const isBudgetPause = (content: MessageContent): boolean =>
  content._tag === "notice" && content.text.startsWith(BUDGET_PAUSE)

export const budgetMessage = (status: BudgetStatus): string =>
  `${status.scope === "thread" ? "This thread" : "This project today"} has used ${formatBudget(status.unit, status.spent)} of its ${formatBudget(status.unit, status.cap)} cap.`
