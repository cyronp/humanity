import {
  type FileDiff,
  isNoProject,
  PROVIDER_NAMES,
  type Session,
  type SessionStatus,
  type ThreadControlToolName,
} from "@humanity/contracts"
import { Option, Schema } from "effect"

const ALWAYS_LOAD = { "anthropic/alwaysLoad": true } as const

const threadId = {
  type: "string",
  description: "The id open_thread gave for the thread.",
} as const

export const THREAD_CONTROL_TOOL_DEFINITIONS = [
  {
    name: "thread_list",
    title: "List the threads you opened",
    description:
      "Lists the threads this thread opened with open_thread: each one's id, title, provider and model, status, folder and branch, and how many files it changed so far with the lines added and removed.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: ALWAYS_LOAD,
  },
  {
    name: "thread_send",
    title: "Send a thread a message",
    description:
      "Sends a follow-up message to a thread you opened, once it has stopped working (thread_result tells you when). The message starts its next turn; call thread_result to wait for its reply. A thread waiting for the human, working or ended takes no message.",
    inputSchema: {
      type: "object",
      properties: {
        thread_id: threadId,
        prompt: { type: "string", description: "The message, self-contained." },
      },
      required: ["thread_id", "prompt"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    _meta: ALWAYS_LOAD,
  },
  {
    name: "thread_diff",
    title: "Read a thread's changes",
    description:
      "Shows what a thread you opened changed in its folder since it started: each file with the lines added and removed, then the unified diff, cut past a limit. A thread that shares the project's checkout also shows what others changed there meanwhile.",
    inputSchema: {
      type: "object",
      properties: { thread_id: threadId },
      required: ["thread_id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: ALWAYS_LOAD,
  },
  {
    name: "thread_cancel",
    title: "Stop a thread",
    description:
      "Stops a thread you opened while it works or waits for the human. Its conversation and files stay as they are, and it takes a new message with thread_send.",
    inputSchema: {
      type: "object",
      properties: { thread_id: threadId },
      required: ["thread_id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    _meta: ALWAYS_LOAD,
  },
]

const IdArgs = Schema.Struct({ thread_id: Schema.String })
const SendArgs = Schema.Struct({ thread_id: Schema.String, prompt: Schema.String })

export const decodeThreadId = (args: unknown): string | undefined =>
  Option.getOrUndefined(Schema.decodeUnknownOption(IdArgs)(args))?.thread_id

export const decodeThreadSend = (
  args: unknown,
): { readonly threadId: string; readonly prompt: string } | undefined => {
  const decoded = Option.getOrUndefined(Schema.decodeUnknownOption(SendArgs)(args))
  return decoded === undefined ? undefined : { threadId: decoded.thread_id, prompt: decoded.prompt }
}

const STATUS: Readonly<Record<SessionStatus, string>> = {
  running: "working",
  waiting_for_human: "waiting for the human",
  idle: "finished its turn",
  interrupted: "stopped",
  error: "stopped on an error",
  ended: "ended",
}

export const threadStatusText = (status: SessionStatus): string => STATUS[status]

export interface DiffTotals {
  readonly files: number
  readonly additions: number
  readonly deletions: number
}

export const describeTotals = (totals: DiffTotals | undefined): string =>
  totals === undefined
    ? "changes unknown"
    : totals.files === 0
      ? "no changes"
      : `${totals.files} ${totals.files === 1 ? "file" : "files"} +${totals.additions} -${totals.deletions}`

export const childPlace = (child: Session): string =>
  isNoProject(child.projectId)
    ? " in a folder of its own"
    : child.inWorktree
      ? `, on branch ${child.branch}`
      : " in the project's checkout"

export const describeChild = (
  child: Session,
  totals: DiffTotals | undefined,
  waitsFor?: ReadonlyArray<string> | undefined,
): string =>
  [
    `${child.id} "${child.title}"`,
    `${PROVIDER_NAMES[child.provider]}${child.model === null ? "" : ` ${child.model}`}`,
    waitsFor === undefined ? STATUS[child.status] : `not started, waits for ${waitsFor.join(", ")}`,
    isNoProject(child.projectId)
      ? "a folder of its own"
      : child.inWorktree
        ? `worktree on ${child.branch}`
        : `the project's checkout on ${child.branch}`,
    describeTotals(totals),
  ].join(" · ")

export const THREAD_DIFF_LIMIT = 30_000

export const unifiedDiff = (files: ReadonlyArray<FileDiff>, limit = THREAD_DIFF_LIMIT): string => {
  const parts: Array<string> = []
  let used = 0
  let omitted = 0
  for (const file of files) {
    const header = [
      `--- ${file.kind === "create" ? "/dev/null" : `a/${file.previousPath ?? file.filePath}`}`,
      `+++ ${file.kind === "delete" ? "/dev/null" : `b/${file.filePath}`}`,
    ]
    const body = file.binary
      ? ["Binary file"]
      : file.hunks.flatMap((hunk) => [
          `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`,
          ...hunk.lines,
        ])
    const text = [...header, ...body].join("\n")
    if (used + text.length > limit) {
      omitted++
      continue
    }
    parts.push(text)
    used += text.length
  }
  return [
    ...parts,
    ...(omitted === 0
      ? []
      : [`(${omitted} more ${omitted === 1 ? "file" : "files"} left out to keep this short)`]),
  ].join("\n")
}

export type { ThreadControlToolName }
