import {
  type ChatMessage,
  type CheckRun,
  type CheckSuite,
  type ToolCall,
  type TurnChanges,
  humanityTool,
  isShellTool,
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
export const latestWorkTurn = (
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

export const checkRows = (runs: ReadonlyArray<CheckRun>, suites: ReadonlyArray<CheckSuite>) =>
  suites.map(({ name }) => {
    const attempts = runs.flatMap((run): CheckEvidence[] => {
      const suite = run.suites.find((item) => item.name === name)
      return suite ? [{ run, suite }] : []
    })
    return { name, latest: attempts[0], attempts }
  })
