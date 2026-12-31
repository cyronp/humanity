import { describe, expect, it } from "vitest"
import type { ChatMessage, ChecksResult, MessageContent, ToolCall } from "@humanity/contracts"
import type { LatestRun } from "../src/features/session/checks.ts"
import { turnCheck } from "../src/features/session/turnResult.ts"
import { snippetHunks } from "../src/features/tools/edits.ts"

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString()

const message = (id: string, minute: number, content: unknown): ChatMessage =>
  ({ id, sessionId: "s", createdAt: at(minute), content: content as MessageContent }) as ChatMessage

const uses = (...ids: ReadonlyArray<string>) =>
  message(`a-${ids.join("-")}`, 1, {
    _tag: "assistant",
    blocks: ids.map((id) => ({ _tag: "tool_use", toolUseId: id, toolName: "", input: {} })),
  })

const call = (
  toolName: string,
  input: unknown,
  status: ToolCall["status"] = "succeeded",
  content = "",
) => ({ toolName, input, status, output: { content, isError: status === "failed" } }) as ToolCall

const calls: Readonly<Record<string, ToolCall>> = {
  edit: call("Edit", { file_path: "a.ts" }),
  refused: call("Edit", { file_path: "a.ts" }, "denied"),
  read: call("Read", { file_path: "a.ts" }),
  suite: call("Bash", { command: "npm test" }),
  broken: call("Bash", { command: "npm test" }, "failed"),
  vitest: call("Bash", { command: "npx vitest run src/a" }),
  later: call("Bash", { command: "npm test", run_in_background: true }),
  checks: call(
    "mcp__humanity__run_checks",
    {},
    "failed",
    "lint passed in 1.0s: `npm run lint`\n\ntest failed (exit 1) in 4.2s: `npm test`",
  ),
}

const suites = [{ name: "test", command: "npm test", autoRun: true }]
const prompt = message("prompt", 0, { _tag: "user", text: "Fix it" })
const turn = message("turn", 2, { _tag: "result", isError: false })

const result = (suite: string, outcome: ChecksResult["outcome"]): ChecksResult => ({
  suite,
  terminalId: null,
  command: suite,
  outcome,
  exitCode: outcome === "passed" ? 0 : 1,
  durationMs: 1_000,
  output: "",
})

const auto = (...results: ReadonlyArray<ChecksResult>) =>
  message("auto", 3, { _tag: "checks", trigger: "auto", results })

const ran = (minute: number, ...results: ReadonlyArray<ChecksResult>): LatestRun => ({
  at: Date.parse(at(minute)),
  state: { _tag: "done", results },
})

const check = (
  messages: ReadonlyArray<ChatMessage>,
  more: Partial<Pick<Parameters<typeof turnCheck>[0], "state" | "latest">> = {},
) => turnCheck({ turn, messages, calls, suites, state: undefined, latest: undefined, ...more })

describe("the check at the end of a turn", () => {
  it("says nothing when nothing was checked", () => {
    expect(check([prompt, uses("read", "edit"), turn])).toBeUndefined()
    expect(check([prompt, uses("edit", "later"), turn])).toBeUndefined()
  })

  it("reads the agent's own last check", () => {
    expect(check([prompt, uses("edit", "suite"), turn])).toEqual({
      tone: "passed",
      name: "test",
      text: "passed",
    })
    expect(check([prompt, uses("suite", "edit", "broken"), turn])).toMatchObject({
      tone: "failed",
      name: "test",
    })
    expect(check([prompt, uses("vitest"), turn])).toEqual({
      tone: "passed",
      command: "npx vitest run src/a",
      text: "passed",
    })
    expect(check([prompt, uses("checks"), turn])).toEqual({
      tone: "failed",
      text: "1 of 2 checks failed",
    })
  })

  it("does not credit a pass from before the last edit", () => {
    expect(check([prompt, uses("suite", "edit"), turn])).toEqual({
      tone: "unsure",
      name: "test",
      text: "passed before the last edit",
    })
    expect(check([prompt, uses("suite", "refused"), turn])?.tone).toBe("passed")
  })

  it("leaves out the checks of earlier turns", () => {
    const earlier = message("earlier", 1, { _tag: "result", isError: false })
    expect(check([prompt, uses("suite"), earlier, uses("edit"), turn])).toBeUndefined()
  })

  it("prefers the project's checks after the turn, and names the message they came in", () => {
    const messages = [prompt, uses("edit", "suite"), turn, auto(result("lint", "failed"))]
    expect(check(messages)).toMatchObject({
      tone: "failed",
      name: "lint",
      text: "failed",
      messageId: "auto",
    })
  })

  it("lets a newer run of yours win, and ignores one from before the turn", () => {
    const messages = [prompt, uses("edit"), turn, auto(result("test", "failed"))]
    const newer = check(messages, { latest: ran(4, result("test", "passed")) })
    expect(newer).toMatchObject({ tone: "passed" })
    expect(newer?.messageId).toBeUndefined()
    expect(check(messages, { latest: ran(1, result("test", "passed")) })?.tone).toBe("failed")
    expect(
      check([prompt, uses("edit"), turn], { latest: ran(1, result("test", "passed")) }),
    ).toBeUndefined()
  })

  it("never calls an unclear run a pass", () => {
    const latest = ran(4, result("test", "passed"), result("e2e", "untracked"))
    expect(check([prompt, turn], { latest })).toMatchObject({
      tone: "unsure",
      text: "Some checks ended without a result",
    })
    expect(check([prompt, turn], { latest: ran(4, result("e2e", "timeout")) })).toMatchObject({
      tone: "unsure",
      text: "is still running",
    })
    expect(
      check([prompt, turn], {
        latest: { at: Date.parse(at(4)), state: { _tag: "error", message: "No shell" } },
      }),
    ).toEqual({ tone: "unsure", text: "The checks did not run", detail: "No shell" })
  })

  it("shows a run in progress before any result", () => {
    expect(
      check([prompt, uses("suite"), turn], { state: { _tag: "running", suites: ["test"] } }),
    ).toEqual({ tone: "running", text: "Running test…" })
  })
})

describe("the lines of a replaced snippet", () => {
  const lines = (before: string, after: string) =>
    snippetHunks({
      toolName: "Edit",
      input: { old_string: before, new_string: after },
      approval: undefined,
    })?.flatMap((hunk) => hunk.lines)

  it("does not mention a missing newline at the end", () => {
    expect(lines("const end = now", "const end = endOfDay(now)")).toEqual([
      "-const end = now",
      "+const end = endOfDay(now)",
    ])
  })

  it("keeps a change that is only a line break, and a snippet taken out", () => {
    expect(lines("a", "a\n")).toEqual([" a", "+"])
    expect(lines("a\nb", "")).toEqual(["-a", "-b"])
  })
})
