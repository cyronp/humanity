import {
  type ChatMessage,
  type CheckSuite,
  type ChecksResult,
  humanityTool,
  isShellTool,
  type ToolCall,
} from "@humanity/contracts"
import { checksWork, toolPhase } from "@/features/chat/turns"
import { inBackground, stringField } from "@/features/tools/inputs"
import { type SuiteLine, suiteLinesOf } from "@/features/tools/renderers/verify"
import { type ChecksState, type LatestRun, resultsTone } from "./checks.ts"

export interface TurnCheck {
  readonly tone: "running" | "passed" | "failed" | "unsure"
  readonly name?: string | undefined
  readonly command?: string | undefined
  readonly text: string
  readonly detail?: string | undefined
  readonly results?: ReadonlyArray<ChecksResult> | undefined
  readonly messageId?: string | undefined
}

type Outcome = SuiteLine["outcome"]

const sumUp = (
  suites: ReadonlyArray<{ readonly name: string; readonly outcome: Outcome }>,
): TurnCheck => {
  const [only] = suites
  const failed = suites.filter((suite) => suite.outcome === "failed").length
  const unsure = suites.some((suite) => suite.outcome === "other")
  const tone = failed > 0 ? "failed" : unsure ? "unsure" : "passed"
  const ended = { passed: "passed", failed: "failed", unsure: "ended without a result" }[tone]
  return suites.length === 1 && only !== undefined
    ? { tone, name: only.name, text: ended }
    : {
        tone,
        text:
          tone === "failed"
            ? `${failed} of ${suites.length} checks failed`
            : tone === "passed"
              ? `${suites.length} checks passed`
              : `Some checks ${ended}`,
      }
}

export const ofResults = (results: ReadonlyArray<ChecksResult>): TurnCheck => {
  const [only] = results
  if (results.length === 1 && only?.outcome === "timeout") {
    return { tone: resultsTone(results), name: only.suite, text: "is still running", results }
  }
  return {
    ...sumUp(
      results.map(({ suite, outcome }) => ({
        name: suite,
        outcome: outcome === "passed" || outcome === "failed" ? outcome : "other",
      })),
    ),
    results,
  }
}

const ofCall = (call: ToolCall, suites: ReadonlyArray<CheckSuite>): TurnCheck | undefined => {
  if (call.status !== "succeeded" && call.status !== "failed") return undefined
  if (call.toolName === humanityTool("run_checks")) {
    const lines = suiteLinesOf(call.output?.content ?? "")
    return lines.length === 0
      ? undefined
      : sumUp(lines.map(({ suite, outcome }) => ({ name: suite, outcome })))
  }
  if (!isShellTool(call.toolName) || inBackground(call.input)) return undefined
  const command = stringField(call.input, "command")?.trim() ?? ""
  const suite = suites.find((each) => each.command.trim() === command)
  if (suite === undefined && !checksWork(command)) return undefined
  const outcome = call.status === "succeeded" ? "passed" : "failed"
  return suite === undefined
    ? { tone: outcome, command, text: outcome }
    : { tone: outcome, name: suite.name, text: outcome }
}

const agentsOwn = (
  messages: ReadonlyArray<ChatMessage>,
  end: number,
  calls: Readonly<Record<string, ToolCall>>,
  suites: ReadonlyArray<CheckSuite>,
): TurnCheck | undefined => {
  let edited = false
  for (let index = end - 1; index >= 0; index--) {
    const { content } = messages[index]!
    if (content._tag === "user" || content._tag === "rewind" || content._tag === "result") break
    if (content._tag !== "assistant") continue
    for (const block of content.blocks.toReversed()) {
      const call = block._tag === "tool_use" ? calls[block.toolUseId] : undefined
      if (call === undefined) continue
      if (toolPhase(call.toolName).kind === "edit") {
        edited ||= call.status === "succeeded"
        continue
      }
      const check = ofCall(call, suites)
      if (check === undefined) continue
      return edited
        ? { ...check, tone: "unsure", text: `${check.text} before the last edit` }
        : check
    }
  }
  return undefined
}

export const turnCheck = ({
  turn,
  messages,
  calls,
  suites,
  state,
  latest,
}: {
  readonly turn: ChatMessage
  readonly messages: ReadonlyArray<ChatMessage>
  readonly calls: Readonly<Record<string, ToolCall>>
  readonly suites: ReadonlyArray<CheckSuite>
  readonly state: ChecksState | undefined
  readonly latest: LatestRun | undefined
}): TurnCheck | undefined => {
  if (state?._tag === "running") {
    const [only] = state.suites
    return {
      tone: "running",
      text:
        state.suites.length === 1 && only !== undefined
          ? `Running ${only}…`
          : `Running ${state.suites.length} checks…`,
    }
  }
  const end = messages.findIndex((message) => message.id === turn.id)
  const after = messages
    .slice(end + 1)
    .findLast((message) => message.content._tag === "checks" && message.content.results.length > 0)
  const mine =
    latest !== undefined && latest.at > Date.parse(after?.createdAt ?? turn.createdAt)
      ? latest.state
      : undefined
  if (mine?._tag === "error") {
    return { tone: "unsure", text: "The checks did not run", detail: mine.message }
  }
  if (mine !== undefined && mine.results.length > 0) return ofResults(mine.results)
  return after?.content._tag === "checks"
    ? { ...ofResults(after.content.results), messageId: after.id }
    : agentsOwn(messages, end, calls, suites)
}
