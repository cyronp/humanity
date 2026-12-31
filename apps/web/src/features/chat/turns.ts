import {
  type AssistantBlock,
  type ChatMessage,
  HUMANITY_MCP_SERVER,
  type MessageContent,
  parseMcpToolName,
  PATCH_TOOL,
  type ReplyPart,
  isShellTool,
  isTodoTool,
  splitReply,
  TERMINAL_TOOLS,
  THREAD_HISTORY_TOOL,
  plural,
  type TurnChanges,
  withoutGoalSignal,
} from "@humanity/contracts"
import { type Edit, editTotals } from "@/features/tools/edits"
import { stringField } from "@/features/tools/inputs"
import { patchFiles } from "@/features/tools/patch"
import type { StepState } from "@/features/tools/registry"
import { COMMENT_TOOL } from "@/features/tools/reviewComments"

type Content<Tag extends MessageContent["_tag"]> = Extract<MessageContent, { _tag: Tag }>

export type TranscriptItem =
  | { readonly _tag: "message"; readonly id: string; readonly message: ChatMessage }
  | {
      readonly _tag: "turn"
      readonly id: string
      readonly startedAt: string
      readonly messages: ReadonlyArray<ChatMessage>
    }

export const transcriptItems = (
  messages: ReadonlyArray<ChatMessage>,
): ReadonlyArray<TranscriptItem> => {
  const items: Array<TranscriptItem> = []
  const owners = new Map<string, Array<ChatMessage>>()
  let turn: Array<ChatMessage> | undefined
  let startedAt: string | undefined
  const own = (message: ChatMessage, owner: Array<ChatMessage>) => {
    if (message.content._tag !== "assistant") return
    for (const block of message.content.blocks) {
      if (block._tag === "tool_use") owners.set(block.toolUseId, owner)
    }
  }
  for (const message of messages) {
    const tag = message.content._tag
    if (tag === "tool_results" || tag === "other") continue
    if (tag === "assistant" && message.content.parentToolUseId !== null) {
      const owner = owners.get(message.content.parentToolUseId)
      if (owner !== undefined && owner !== turn) {
        owner.push(message)
        own(message, owner)
        continue
      }
    }
    if (tag === "assistant" || tag === "system_init" || tag === "result") {
      if (turn === undefined) {
        turn = []
        items.push({
          _tag: "turn",
          id: message.id,
          startedAt: startedAt ?? message.createdAt,
          messages: turn,
        })
      }
      turn.push(message)
      own(message, turn)
      if (tag === "result") {
        turn = undefined
        startedAt = undefined
      }
      continue
    }
    turn = undefined
    if (tag === "user") startedAt = message.createdAt
    items.push({ _tag: "message", id: message.id, message })
  }
  return items
}

export const itemOfMessage = (
  items: ReadonlyArray<TranscriptItem>,
): ReadonlyMap<string, string> => {
  const owner = new Map<string, string>()
  for (const item of items) {
    if (item._tag === "message") owner.set(item.id, item.id)
    else for (const message of item.messages) owner.set(message.id, item.id)
  }
  return owner
}

export type Step =
  | { readonly _tag: "text"; readonly text: string }
  | { readonly _tag: "thinking"; readonly text: string }
  | {
      readonly _tag: "tool"
      readonly toolUseId: string
      readonly toolName: string
      readonly input: unknown
    }

export type ToolStep = Extract<Step, { _tag: "tool" }>

export const isToolStep = (step: Step): step is ToolStep => step._tag === "tool"

/** The last thing the agent wrote before it went back to work. */
export const lastSaid = (steps: ReadonlyArray<Step>): string | undefined =>
  steps.findLast((step) => step._tag === "text")?.text

export interface TurnParts {
  readonly init: Content<"system_init"> | undefined
  readonly steps: ReadonlyArray<Step>
  readonly reply: ReadonlyArray<ReplyPart>
  readonly subagents: ReadonlyMap<string, ReadonlyArray<Step>>
  readonly result: Content<"result"> | undefined
}

const stepOf = (block: AssistantBlock): Step | undefined => {
  switch (block._tag) {
    case "text":
      return block.text.trim() === "" ? undefined : { _tag: "text", text: block.text }
    case "thinking":
      return block.text.trim() === "" ? undefined : { _tag: "thinking", text: block.text }
    case "tool_use":
      return {
        _tag: "tool",
        toolUseId: block.toolUseId,
        toolName: block.toolName,
        input: block.input,
      }
  }
}

const stepsOf = (blocks: ReadonlyArray<AssistantBlock>): ReadonlyArray<Step> =>
  blocks.map(stepOf).filter((step) => step !== undefined)

const withoutSignals = (reply: ReadonlyArray<ReplyPart>): ReadonlyArray<ReplyPart> =>
  reply.flatMap((part): ReadonlyArray<ReplyPart> => {
    if (part._tag !== "text") return [part]
    const text = withoutGoalSignal(part.text)
    return text === part.text ? [part] : text.trim() === "" ? [] : [{ ...part, text }]
  })

export const turnParts = (messages: ReadonlyArray<ChatMessage>): TurnParts => {
  let init: Content<"system_init"> | undefined
  let result: Content<"result"> | undefined
  const all: Array<AssistantBlock> = []
  const subagents = new Map<string, Array<Step>>()
  for (const message of messages) {
    const content = message.content
    if (content._tag === "system_init") init = content
    else if (content._tag === "result") result = content
    else if (content._tag === "assistant") {
      if (content.parentToolUseId === null) {
        all.push(...content.blocks)
        continue
      }
      const steps = subagents.get(content.parentToolUseId) ?? []
      steps.push(...stepsOf(content.blocks))
      subagents.set(content.parentToolUseId, steps)
    }
  }
  const { work, reply } = splitReply(all)
  return { init, steps: stepsOf(work), reply: withoutSignals(reply), subagents, result }
}

export type PhaseKind = "explore" | "edit" | "run" | "integration" | "other" | "notes"

export interface Phase {
  readonly kind: PhaseKind
  readonly server?: string
  readonly steps: ReadonlyArray<Step>
}

const EXPLORE_TOOLS = new Set([
  "Read",
  "Glob",
  "Grep",
  "LS",
  "NotebookRead",
  "WebSearch",
  "WebFetch",
  THREAD_HISTORY_TOOL,
])
const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit", PATCH_TOOL])
const RUN_TOOLS = new Set(["BashOutput", "KillShell", ...TERMINAL_TOOLS])

export const toolPhase = (toolName: string): Omit<Phase, "steps"> => {
  if (EXPLORE_TOOLS.has(toolName)) return { kind: "explore" }
  if (EDIT_TOOLS.has(toolName)) return { kind: "edit" }
  if (isShellTool(toolName) || RUN_TOOLS.has(toolName)) return { kind: "run" }
  const server = parseMcpToolName(toolName)?.server
  return server === undefined || server === HUMANITY_MCP_SERVER
    ? { kind: "other" }
    : { kind: "integration", server }
}

const says = (phase: Phase) => phase.steps.some((step) => step._tag === "text")

export const phasesOf = (steps: ReadonlyArray<Step>): ReadonlyArray<Phase> => {
  const phases: Array<Phase> = []
  const join = (phase: Phase, step: Step, kind: Omit<Phase, "steps"> = phase) => {
    phases[phases.length - 1] = { ...phase, ...kind, steps: [...phase.steps, step] }
  }
  for (const step of steps) {
    const last = phases.at(-1)
    if (step._tag === "text") {
      phases.push({ kind: "notes", steps: [step] })
      continue
    }
    if (step._tag === "thinking") {
      if (last === undefined || says(last)) phases.push({ kind: "notes", steps: [step] })
      else join(last, step)
      continue
    }
    const next = toolPhase(step.toolName)
    const joins =
      last !== undefined &&
      (last.kind === "notes"
        ? !says(last)
        : next.kind !== "other" && last.kind === next.kind && last.server === next.server)
    if (joins) join(last, step, next)
    else phases.push({ ...next, steps: [step] })
  }
  return phases
}

export const thoughtPreview = (text: string): string => {
  const line = text
    .split("\n")
    .map((each) => each.trim())
    .find((each) => each !== "")
  return (line ?? "").replace(/^(?:#+|[-*])\s+/, "").replace(/\*\*|__|`/g, "")
}

const SEARCH_TOOLS = new Set(["Glob", "Grep", "LS"])
const WEB_TOOLS = new Set(["WebSearch", "WebFetch"])

const editedPaths = (tool: ToolStep): ReadonlyArray<string> => {
  if (tool.toolName === PATCH_TOOL) return patchFiles(tool.input).map((file) => file.path)
  const path = stringField(tool.input, "file_path") ?? stringField(tool.input, "notebook_path")
  return path === undefined ? [] : [path]
}

export interface PhaseSummary {
  readonly verb: string
  readonly object: string
}

const fileName = (path: string) => path.replace(/\\/g, "/").split("/").pop() ?? path

export const phaseSummary = (phase: Phase): PhaseSummary => {
  const tools = phase.steps.filter(isToolStep)
  switch (phase.kind) {
    case "explore": {
      const reads = tools.filter((tool) => tool.toolName === "Read").length
      const searches = tools.filter((tool) => SEARCH_TOOLS.has(tool.toolName)).length
      const web = tools.filter((tool) => WEB_TOOLS.has(tool.toolName)).length
      const others = tools.length - reads - searches - web
      return {
        verb: "Explored",
        object: [
          reads > 0 ? plural(reads, "file") : null,
          searches > 0 ? plural(searches, "search", "searches") : null,
          web > 0 ? plural(web, "web lookup") : null,
          others > 0 ? plural(others, "other read") : null,
        ]
          .filter((part) => part !== null)
          .join(", "),
      }
    }
    case "edit": {
      const paths = [...new Set(tools.flatMap(editedPaths))]
      return {
        verb: "Edited",
        object:
          paths.length === 1 || paths.length === 2
            ? paths.map(fileName).join(" and ")
            : plural(paths.length || tools.length, "file"),
      }
    }
    case "run":
      return { verb: "Ran", object: plural(tools.length, "command") }
    case "integration":
      return { verb: "Used", object: `${phase.server ?? "a tool"} ${tools.length} times` }
    case "other":
    case "notes":
      return { verb: "", object: "" }
  }
}

export interface TurnOutcome {
  readonly files: number
  readonly lines: { readonly added: number; readonly removed: number } | undefined
  /** The last command that checks the work, such as a test run. */
  readonly check: { readonly tool: ToolStep; readonly passed: boolean } | undefined
  readonly comments: number
  /** What to say when the turn changed no file and checked nothing. */
  readonly otherwise: string | undefined
}

const CHECK_WORDS =
  /(?:^|[\s:]|\.bin\/)(?:tests?|vitest|jest|pytest|playwright|cypress|lint|eslint|biome|clippy|mypy|tsc|type-?check|checks?|build|verify)(?=$|[\s:])/i
const FILE_COMMANDS =
  /^\s*(?:cat|cd|cp|echo|find|git|grep|head|ls|mkdir|mv|rg|rm|sed|tail|touch|Get-Content|Get-ChildItem|Get-Item|Select-String|Test-Path|Write-Output)\b/i

export const checksWork = (command: string): boolean =>
  command
    .replace(/(["']).*?\1/g, " ")
    .split(/&&|\|\|?|;|\n/)
    .some((part) => !FILE_COMMANDS.test(part) && CHECK_WORDS.test(part))

export const turnOutcome = (
  steps: ReadonlyArray<Step>,
  stateOf: (tool: ToolStep) => StepState,
  changes: TurnChanges | undefined,
  approvalOf: (tool: ToolStep) => Edit["approval"],
  commentsOf: (tool: ToolStep) => number = () => 0,
): TurnOutcome => {
  const tools = steps.filter(isToolStep).filter((tool) => !isTodoTool(tool.toolName))
  const edits = tools.filter(
    (tool) => EDIT_TOOLS.has(tool.toolName) && stateOf(tool) === "succeeded",
  )
  const files = changes?.files ?? new Set(edits.flatMap(editedPaths)).size
  const commands = tools.filter((tool) => isShellTool(tool.toolName))
  const checked = commands.findLast(
    (tool) =>
      (stateOf(tool) === "succeeded" || stateOf(tool) === "failed") &&
      checksWork(stringField(tool.input, "command") ?? ""),
  )
  const explored = tools.filter((tool) => EXPLORE_TOOLS.has(tool.toolName))
  const comments = tools
    .filter((tool) => tool.toolName === COMMENT_TOOL && stateOf(tool) === "succeeded")
    .reduce((sum, tool) => sum + commentsOf(tool), 0)
  return {
    files,
    comments,
    lines:
      changes === undefined
        ? editTotals(edits.map((tool) => ({ ...tool, approval: approvalOf(tool) })))
        : { added: changes.additions, removed: changes.deletions },
    check:
      checked === undefined
        ? undefined
        : { tool: checked, passed: stateOf(checked) === "succeeded" },
    otherwise:
      files > 0 || checked !== undefined || comments > 0
        ? undefined
        : commands.length > 0
          ? `Ran ${plural(commands.length, "command")}`
          : tools.length === 0
            ? undefined
            : explored.length === tools.length
              ? `Explored ${phaseSummary({ kind: "explore", steps: explored }).object}`
              : plural(tools.length, "step"),
  }
}

export const formatWorked = (ms: number): string => {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const restSeconds = seconds % 60
  if (minutes < 60) return restSeconds === 0 ? `${minutes}m` : `${minutes}m ${restSeconds}s`
  const hours = Math.floor(minutes / 60)
  const restMinutes = minutes % 60
  return restMinutes === 0 ? `${hours}h` : `${hours}h ${restMinutes}m`
}

export const workedMs = (
  startedAt: string,
  messages: ReadonlyArray<ChatMessage>,
  result: Content<"result"> | undefined,
): number | undefined => {
  if (result !== undefined && result.durationMs > 0) return result.durationMs
  const last = messages.at(-1)
  if (last === undefined) return undefined
  const ms = Date.parse(last.createdAt) - Date.parse(startedAt)
  return Number.isFinite(ms) && ms >= 0 ? ms : undefined
}
