import { Schema } from "effect"
import { codeFence, plural } from "../text.ts"

export const ChecksOutcome = Schema.Literals(["passed", "failed", "timeout", "untracked"])
export type ChecksOutcome = typeof ChecksOutcome.Type

export const ChecksResult = Schema.Struct({
  suite: Schema.String,
  terminalId: Schema.NullOr(Schema.String),
  command: Schema.String,
  outcome: ChecksOutcome,
  exitCode: Schema.NullOr(Schema.Number),
  durationMs: Schema.NullOr(Schema.Number),
  output: Schema.String,
})
export type ChecksResult = typeof ChecksResult.Type

export const ChecksTrigger = Schema.Literals(["human", "agent", "auto"])
export type ChecksTrigger = typeof ChecksTrigger.Type

export const CheckRevision = Schema.Struct({
  head: Schema.String,
  fingerprint: Schema.String,
})
export type CheckRevision = typeof CheckRevision.Type

export const CheckRun = Schema.Struct({
  id: Schema.String,
  messageId: Schema.NullOr(Schema.String),
  trigger: ChecksTrigger,
  startedAt: Schema.String,
  endedAt: Schema.NullOr(Schema.String),
  state: Schema.Literals(["running", "completed", "interrupted"]),
  revision: Schema.NullOr(CheckRevision),
  freshness: Schema.Literals(["current", "outdated", "unknown"]),
  suites: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      definitionChanged: Schema.Boolean,
      result: Schema.NullOr(ChecksResult),
    }),
  ),
})
export type CheckRun = typeof CheckRun.Type

export const RequirementText = Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(500))
export const RequirementChange = Schema.Union([
  Schema.TaggedStruct("Add", {
    text: RequirementText,
    suite: Schema.NullOr(Schema.String.check(Schema.isMaxLength(40))),
    imageId: Schema.NullOr(Schema.String.check(Schema.isMaxLength(128))),
  }),
  Schema.TaggedStruct("Review", { id: Schema.String, confirmed: Schema.Boolean }),
  Schema.TaggedStruct("Remove", { id: Schema.String }),
])
export type RequirementChange = typeof RequirementChange.Type

export const ProofRequirement = Schema.Struct({
  id: Schema.String,
  text: RequirementText,
  suite: Schema.NullOr(Schema.String),
  imageId: Schema.NullOr(Schema.String),
  reviewedAt: Schema.NullOr(Schema.String),
  review: Schema.Literals(["pending", "confirmed", "outdated", "unknown"]),
})
export type ProofRequirement = typeof ProofRequirement.Type

export const ProofOfWork = Schema.Struct({
  requirements: Schema.Array(ProofRequirement),
  checkedAt: Schema.String,
  runs: Schema.Array(CheckRun),
})
export type ProofOfWork = typeof ProofOfWork.Type

export const MAX_SUITE_NAME_LENGTH = 40
export const MAX_CHECK_SUITES = 12
export const MAX_SUITE_COMMAND_LENGTH = 4_000

export const isSuiteName = (name: string): boolean =>
  /^[A-Za-z0-9][\w.:-]*$/.test(name) && name.length <= MAX_SUITE_NAME_LENGTH

export const CheckSuite = Schema.Struct({
  name: Schema.String.check(Schema.makeFilter(isSuiteName)),
  command: Schema.String.check(Schema.isMaxLength(MAX_SUITE_COMMAND_LENGTH)),
  autoRun: Schema.Boolean,
})
export type CheckSuite = typeof CheckSuite.Type

export const CheckCategory = Schema.Literals(["lint", "typecheck", "test", "build", "e2e"])
export type CheckCategory = typeof CheckCategory.Type

export const DiscoveredCheck = Schema.Struct({
  name: Schema.String.check(Schema.makeFilter(isSuiteName)),
  category: CheckCategory,
  scriptName: Schema.String,
  command: Schema.String.check(Schema.isMaxLength(MAX_SUITE_COMMAND_LENGTH)),
  workingFolder: Schema.String,
  packageName: Schema.NullOr(Schema.String),
  scriptBody: Schema.String,
  recommendedAutoRun: Schema.Boolean,
  selectedByDefault: Schema.Boolean,
})
export type DiscoveredCheck = typeof DiscoveredCheck.Type

export const DiscoveredChecks = Schema.Struct({
  suggestions: Schema.Array(DiscoveredCheck),
})
export type DiscoveredChecks = typeof DiscoveredChecks.Type

export const CHECKS_TIMEOUT_MS = 1_800_000
export const CHECKS_OUTPUT_LINES = 200
export const CHECKS_MESSAGE_LINES = 80
export const CHECKS_AGENT_LINES = 60

export const DEFAULT_SUITE_NAME = "checks"

export const scriptCommand = (script: string | null): string | undefined => {
  const lines = (script ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
  return lines.length === 0 ? undefined : lines.join(" && ")
}

export const checkSuitesOf = (settings: {
  readonly checks: ReadonlyArray<CheckSuite>
  readonly checkScript: string | null
}): ReadonlyArray<CheckSuite> => {
  const named = settings.checks.flatMap((suite) => {
    const command = scriptCommand(suite.command)
    return command === undefined ? [] : [{ ...suite, command }]
  })
  if (named.length > 0) return named
  const command = scriptCommand(settings.checkScript)
  return command === undefined ? [] : [{ name: DEFAULT_SUITE_NAME, command, autoRun: true }]
}

export const formatDuration = (ms: number | null): string =>
  ms === null ? "" : ms < 1_000 ? `${Math.round(ms)}ms` : `${(ms / 1_000).toFixed(1)}s`

export const describeChecksResult = (result: ChecksResult): string => {
  const time = result.durationMs === null ? "" : ` in ${formatDuration(result.durationMs)}`
  switch (result.outcome) {
    case "passed":
      return `${result.suite} passed${time}`
    case "failed":
      return `${result.suite} failed${result.exitCode === null ? "" : ` (exit ${result.exitCode})`}${time}`
    case "timeout":
      return `${result.suite} still running after 30 minutes`
    case "untracked":
      return `${result.suite} ran without telling how it ended`
  }
}

export const checksOverview = (results: ReadonlyArray<ChecksResult>): string =>
  results.map(describeChecksResult).join(" · ")

const tail = (output: string, lines: number) => {
  const all = output.trimEnd().split(/\r?\n/)
  return { shown: all.slice(-lines), total: all.length }
}

export const checksMessage = (results: ReadonlyArray<ChecksResult>): string => {
  const failed = results.filter((result) => result.outcome === "failed")
  const sections = failed.flatMap((result) => {
    const { shown, total } = tail(result.output, CHECKS_MESSAGE_LINES)
    const fence = codeFence(result.output)
    return [
      `\`${result.suite}\` failed${result.exitCode === null ? "" : ` (exit code ${result.exitCode})`}: \`${result.command}\``,
      shown.length < total ? `Its last ${shown.length} lines of output:` : "Its output:",
      fence,
      ...shown,
      fence,
      "",
    ]
  })
  return [
    `${plural(failed.length, "check")} failed.`,
    "",
    ...sections,
    "Fix what fails, then run the checks again.",
  ].join("\n")
}

export const checksReportForAgent = (results: ReadonlyArray<ChecksResult>): string =>
  results
    .map((result) => {
      const head = `${describeChecksResult(result)}: \`${result.command}\``
      if (result.outcome === "passed") return head
      const { shown, total } = tail(result.output, CHECKS_AGENT_LINES)
      if (shown.join("").trim() === "") return head
      return [
        head,
        shown.length < total ? `Last ${shown.length} lines:` : "Output:",
        ...shown.map((line) => `  ${line}`),
      ].join("\n")
    })
    .join("\n\n")
