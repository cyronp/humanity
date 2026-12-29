import {
  type ChatMessage,
  type CheckRun,
  type CheckSuite,
  type ProofOfWork,
  type ToolCall,
  type TurnChanges,
  humanityTool,
  isShellTool,
  maskCommandSecrets,
} from "@humanity/contracts"
import { checksWork, toolPhase } from "@/features/chat/turns"
import { stringField } from "@/features/tools/inputs"
import { suiteLinesOf } from "@/features/tools/renderers/verify"

const showsWork = (call: ToolCall, suites: ReadonlyArray<CheckSuite>) => {
  const { toolName, status, input } = call
  if (status !== "succeeded" && status !== "failed") return false
  if (toolPhase(toolName).kind === "edit") return status === "succeeded"
  if (toolName === humanityTool("run_checks")) {
    // A failed suite has a report. A refused or invalid request has none.
    return status === "succeeded" || suiteLinesOf(call.output?.content ?? "").length > 0
  }
  if (!isShellTool(toolName) && toolName !== humanityTool("terminal_open")) return false
  const command = stringField(input, "command")?.trim()
  return (
    !!command && (checksWork(command) || suites.some((suite) => suite.command.trim() === command))
  )
}

// Only the latest completed turn can supply the footer, even when older work
// and asynchronous check notifications are still in the transcript.
export const latestProofTurn = (
  messages: ReadonlyArray<ChatMessage>,
  calls: Readonly<Record<string, ToolCall>>,
  changes: Readonly<Record<string, TurnChanges>>,
  suites: ReadonlyArray<CheckSuite>,
): ChatMessage | undefined => {
  let result: ChatMessage | undefined
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]!
    const { content } = message
    if (content._tag === "user" || content._tag === "rewind") break
    if (content._tag === "result") {
      if (result) break
      if ((changes[message.id]?.files ?? 0) > 0) return message
      result = message
    } else if (result && content._tag === "assistant") {
      for (const block of content.blocks) {
        if (block._tag !== "tool_use") continue
        const call = calls[block.toolUseId]
        if (call && showsWork(call, suites)) return result
      }
    }
  }
  return undefined
}

type SuiteRun = CheckRun["suites"][number]
export interface CheckEvidence {
  readonly run: CheckRun
  readonly suite: SuiteRun
}

export const evidenceLabel = (evidence: CheckEvidence | undefined): string => {
  if (!evidence) return "Never run"
  const { run, suite } = evidence
  if (run.state === "running") return "Running"
  if (run.state === "interrupted" || !suite.result) return "Interrupted"
  const outcome = {
    passed: "Passed",
    failed: "Failed",
    timeout: "Timed out",
    untracked: "Untracked",
  }[suite.result.outcome]
  if (suite.definitionChanged) return outcome + " · Check changed"
  if (run.freshness === "outdated") return outcome + " · Outdated"
  if (run.freshness === "unknown") return outcome + " · Freshness unknown"
  return outcome
}

export const verified = ({ run, suite }: CheckEvidence) =>
  run.state === "completed" &&
  run.freshness === "current" &&
  !suite.definitionChanged &&
  suite.result?.outcome === "passed"

export const proofRows = (proof: ProofOfWork, suites: ReadonlyArray<CheckSuite>) =>
  suites.map(({ name }) => {
    const attempts = proof.runs.flatMap((run): CheckEvidence[] => {
      const suite = run.suites.find((item) => item.name === name)
      return suite ? [{ run, suite }] : []
    })
    return { name, latest: attempts[0], attempts }
  })

export const reviewLabel = {
  pending: "Needs review",
  confirmed: "Confirmed by you",
  outdated: "Manual review outdated",
  unknown: "Manual review · Freshness unknown",
}

// Include only suite names, statuses and review counts. Logs and user text stay local.
export const proofMarkdown = (proof: ProofOfWork, suites: ReadonlyArray<CheckSuite>) => {
  const rows = proofRows(proof, suites)
  return [
    "## Proof of work",
    "",
    "Local checks as of " + proof.checkedAt,
    "",
    ...rows.map(
      ({ name, latest }) => "- " + maskCommandSecrets(name) + " — " + evidenceLabel(latest),
    ),
    ...(rows.length === 0 ? ["- No project checks configured"] : []),
    "",
    proof.requirements.length === 0
      ? "No requirements recorded."
      : proof.requirements.filter((item) => item.review === "confirmed").length +
        " of " +
        proof.requirements.length +
        " requirements manually confirmed on this revision.",
    ...proof.requirements.map((item, index) => {
      const linked = rows.find((row) => row.name === item.suite)
      const check = item.suite
        ? " · " +
          maskCommandSecrets(item.suite) +
          " · " +
          (linked ? evidenceLabel(linked.latest) : "Check removed")
        : ""
      return "- Requirement " + (index + 1) + " — " + reviewLabel[item.review] + check
    }),
  ].join("\n")
}
