import type { ToolCall } from "./Session.ts"

export const STUCK_REPETITIONS = 3

export interface StuckRun {
  readonly key: string
  readonly command: string
  readonly count: number
  readonly failure: string
  readonly attempts: ReadonlyArray<string>
}

const SHELL_TOOLS = new Set(["Bash", "PowerShell"])
const CHECK_TOOL = "mcp__humanity__run_checks"

const WAITING =
  /\b(--watch(?:All)?\b(?!=false)|watch|tail\s+-f|sleep|Start-Sleep|wait-on|until|while|ping|curl[^|;&]*(?:health|localhost|127\.0\.0\.1)|gh\s+(?:run|pr)\s+(?:watch|checks|view)|glab\s+ci\s+(?:status|view)|kubectl\s+(?:get|wait|rollout)|docker\s+(?:ps|inspect|logs)|nc\s+-z|Test-NetConnection)\b/i

const field = (input: unknown, key: string): string | undefined => {
  if (typeof input !== "object" || input === null) return undefined
  const value = (input as Record<string, unknown>)[key]
  return typeof value === "string" ? value : undefined
}

export const normalizedCommand = (command: string): string => {
  let text = command.trim().replace(/\s+/g, " ")
  text = text.replace(/^cd (?:"[^"]*"|'[^']*'|\S+) ?(?:&&|;) ?/, "")
  text = text.replace(/(?:^| )2>&1(?= |$)/g, " ").replace(/ +/g, " ").trim()
  const pipe = text.lastIndexOf("|")
  if (pipe !== -1) {
    const tail = text.slice(pipe + 1).trimStart()
    if (/^(?:tail|head|Select-Object)\b/i.test(tail)) {
      text = text.slice(0, pipe).trimEnd()
    }
  }
  return text
}

/** An output without what changes on every run: times, addresses, ids, colors. */
export const failureSignature = (output: string): string => {
  const lines = output
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "")
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?/g, "<time>")
        .replace(/\b\d\d?:\d\d:\d\d\b(?:\s?[AP]M)?/gi, "<time>")
        .replace(/\b\d+(?:\.\d+)?\s?(?:ms|s|sec|seconds|m|min)\b/gi, "<duration>")
        .replace(/0x[0-9a-f]+/gi, "<address>")
        .replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi, "<id>")
        .replace(/\bpid[ =:]*\d+/gi, "<pid>")
        .trim(),
    )
    .filter((line) => line !== "")
  const errors = lines.filter((line) =>
    /error|fail|cannot|not found|exception|expected|assert|denied|undefined|✗|×/i.test(line),
  )
  return (errors.length > 0 ? errors : lines.slice(-20)).slice(0, 40).join("\n")
}

const headlineOf = (signature: string) => {
  const [first = "It failed the same way."] = signature.split("\n")
  return first.length > 160 ? `${first.slice(0, 159)}…` : first
}

interface StuckStreak {
  readonly signature: string
  readonly attempts: ReadonlyArray<string>
}

export type StuckStreaks = Map<string, StuckStreak>

export const trackStuck = (streaks: StuckStreaks, call: ToolCall): void => {
  if (call.status !== "failed" && call.status !== "succeeded") return
  const command =
    call.toolName === CHECK_TOOL
      ? "Run checks"
      : SHELL_TOOLS.has(call.toolName)
        ? normalizedCommand(field(call.input, "command") ?? "")
        : ""
  if (command === "" || WAITING.test(command)) return
  const output = call.output?.content ?? ""
  const failed =
    call.status === "failed" ||
    call.output?.isError === true ||
    (call.toolName === CHECK_TOOL && /\b(?:failed|timed out)\b/i.test(output))
  if (!failed) {
    // A command that passes is progress, whatever failed before it.
    streaks.delete(command)
    if (call.toolName === CHECK_TOOL) streaks.clear()
    return
  }
  const signature = failureSignature(output)
  const streak = streaks.get(command)
  const before = streak?.signature === signature ? streak.attempts : []
  streaks.delete(command)
  streaks.set(command, { signature, attempts: [...before, call.toolUseId] })
}

export const stuckRunIn = (
  streaks: StuckStreaks,
  threshold = STUCK_REPETITIONS,
): StuckRun | undefined => {
  const newest = [...streaks].findLast(([, { attempts }]) => attempts.length >= threshold)
  if (newest === undefined) return undefined
  const [command, { signature, attempts }] = newest
  return {
    key: `${command}\n${attempts[0] ?? ""}`,
    command,
    count: attempts.length,
    failure: headlineOf(signature),
    attempts,
  }
}

/** The newest streak of one command failing the same way, when it is long enough to say so. */
export const stuckRunOf = (
  calls: ReadonlyArray<ToolCall>,
  threshold = STUCK_REPETITIONS,
): StuckRun | undefined => {
  const streaks: StuckStreaks = new Map()
  for (const call of calls) trackStuck(streaks, call)
  return stuckRunIn(streaks, threshold)
}
