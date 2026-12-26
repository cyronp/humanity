import {
  asksBeforeChecks,
  type Autonomy,
  type CheckSuite,
  type CheckToolName,
  type ChecksResult,
  checksReportForAgent,
  RUN_CHECKS_TOOL,
  type SecretFinding,
} from "@humanity/contracts"
import { Effect, Option, Schema } from "effect"
import { randomUUID } from "node:crypto"
import type { PermissionDecision, ToolPermissionRequest } from "../agent/AgentRunner.ts"
import type { ToolText } from "../terminal/agentTools.ts"

const ALWAYS_LOAD = { "anthropic/alwaysLoad": true } as const

export const CHECK_TOOL_DEFINITIONS = [
  {
    name: "run_checks",
    title: "Run the project's checks",
    description:
      "Runs the checks the human set for this project (such as typecheck, lint, test), each in a terminal of this thread the human sees, and waits for them. Pass `suite` to run one of them; leave it out to run all. Returns, for each, whether it passed, its exit code, how long it took and the end of its output when it failed. Run them after changing code, before saying you are done. In a thread that asks first, the human allows it before.",
    inputSchema: {
      type: "object",
      properties: {
        suite: { type: "string", description: "The name of one suite, as the project names it." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    _meta: ALWAYS_LOAD,
  },
  {
    name: "scan_secrets",
    title: "Scan for secrets",
    description:
      "Looks for secrets (private keys, cloud, forge and payment tokens, passwords in URLs, long random values given secret-looking names, files on the project's sensitive list) in what would leave the machine: `uncommitted` (the default: the changes and untracked files a commit would add) or `unpushed` (the commits not on the remote yet). Values are masked. Run it before committing or pushing; Humanity also runs it itself and asks the human when a commit or push would carry one.",
    inputSchema: {
      type: "object",
      properties: { scope: { type: "string", enum: ["uncommitted", "unpushed"] } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: ALWAYS_LOAD,
  },
]

const RunArgs = Schema.Struct({ suite: Schema.optional(Schema.String) })
const ScanArgs = Schema.Struct({
  scope: Schema.optional(Schema.Literals(["uncommitted", "unpushed"])),
})

export interface CheckToolsDeps {
  readonly suites: Effect.Effect<ReadonlyArray<CheckSuite>, string>
  readonly run: (
    suites: ReadonlyArray<CheckSuite>,
  ) => Effect.Effect<ReadonlyArray<ChecksResult>, string>
  readonly scan: (scope: "uncommitted" | "unpushed") => Effect.Effect<ReadonlyArray<SecretFinding>>
  readonly autonomy: Effect.Effect<Autonomy>
  readonly decide: (request: ToolPermissionRequest) => Effect.Effect<PermissionDecision>
}

const ok = (text: string): ToolText => ({ text, isError: false })
const fail = (text: string): ToolText => ({ text, isError: true })

export const describeFindings = (
  scope: "uncommitted" | "unpushed",
  findings: ReadonlyArray<SecretFinding>,
): string => {
  const where = scope === "uncommitted" ? "the uncommitted changes" : "the commits not pushed yet"
  if (findings.length === 0) return `No secrets found in ${where}.`
  return [
    `${findings.length === 1 ? "1 possible secret" : `${findings.length} possible secrets`} in ${where}:`,
    ...findings.map(
      (finding) =>
        `- ${finding.file}${finding.line === null ? "" : `:${finding.line}`} ${finding.kind}${finding.excerpt === "" ? "" : `: ${finding.excerpt}`}`,
    ),
    "Move each value out of the code (an environment variable, an ignored file) before committing or pushing.",
  ].join("\n")
}

export const makeCheckTools = (deps: CheckToolsDeps) => {
  const run = (args: unknown, toolUseId: string | undefined) =>
    Effect.gen(function* () {
      const decoded = Schema.decodeUnknownOption(RunArgs)(args)
      if (Option.isNone(decoded)) {
        return fail("The arguments do not match run_checks's input schema; see its description.")
      }
      const all = yield* deps.suites.pipe(Effect.result)
      if (all._tag === "Failure") return fail(all.failure)
      if (all.success.length === 0) {
        return fail(
          "This project has no checks. The human sets them in Settings, under Projects; until then, run the project's own commands with your shell.",
        )
      }
      const wanted = decoded.value.suite?.trim()
      const chosen =
        wanted === undefined || wanted === ""
          ? all.success
          : all.success.filter((suite) => suite.name === wanted)
      if (chosen.length === 0) {
        return fail(
          `No suite named "${wanted}". This project's: ${all.success.map((suite) => suite.name).join(", ")}.`,
        )
      }
      if (asksBeforeChecks(yield* deps.autonomy)) {
        const decision = yield* deps.decide({
          toolName: RUN_CHECKS_TOOL,
          input: {
            command: chosen.map((suite) => suite.command).join(" ; "),
            description: `Run ${chosen.map((suite) => suite.name).join(", ")}`,
          },
          toolUseId: toolUseId ?? `checks-${randomUUID()}`,
        })
        if (decision.behavior === "deny") return fail(`No check ran. ${decision.message}`)
      }
      const ran = yield* deps.run(chosen).pipe(Effect.result)
      if (ran._tag === "Failure") return fail(ran.failure)
      const report = checksReportForAgent(ran.success)
      return ran.success.some((result) => result.outcome !== "passed") ? fail(report) : ok(report)
    })

  const scan = (args: unknown) =>
    Effect.gen(function* () {
      const decoded = Schema.decodeUnknownOption(ScanArgs)(args)
      if (Option.isNone(decoded)) {
        return fail("The arguments do not match scan_secrets's input schema; see its description.")
      }
      const scope = decoded.value.scope ?? "uncommitted"
      const findings = yield* deps.scan(scope)
      return ok(describeFindings(scope, findings))
    })

  return (
    tool: CheckToolName,
    args: unknown,
    toolUseId?: string | undefined,
  ): Effect.Effect<ToolText> => (tool === "run_checks" ? run(args, toolUseId) : scan(args))
}
