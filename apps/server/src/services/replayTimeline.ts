import {
  activityOf,
  type Capture,
  type ChatMessage,
  type ChecksResult,
  type ChecksTrigger,
  type DecisionRecord,
  describeChecksResult,
  editedPathsOf,
  PROVIDER_NAMES,
  type ReplayEntry,
  type ReplayRevision,
  type RevisionCheck,
  type ToolCall,
  type TurnChanges,
} from "@humanity/contracts"

export interface RecordedRun {
  readonly id: string
  readonly messageId: string | null
  readonly trigger: ChecksTrigger
  readonly startedAt: string
  readonly endedAt: string | null
  /** The files did not change while it ran. */
  readonly steady: boolean
  readonly suites: ReadonlyArray<{ readonly name: string; readonly definition: string }>
  readonly results: ReadonlyArray<ChecksResult>
}

export interface Snapshot {
  readonly messageId: string
  readonly commit: string
  readonly createdAt: string
}

export const beforeId = (messageId: string) => `before:${messageId}`
export const afterId = (messageId: string) => `after:${messageId}`

const TITLE = 160

const lineOf = (text: string) => {
  const line = text.trim().split("\n")[0] ?? ""
  return line.length <= TITLE ? line : `${line.slice(0, TITLE - 1)}…`
}

export type StoredRevision = ReplayRevision & { readonly commit: string; readonly tree: string }

/** Every file state Humanity kept, oldest first, with the checks that ran on exactly it. */
export const revisionsOf = (options: {
  readonly messages: ReadonlyArray<ChatMessage>
  readonly starts: ReadonlyArray<Snapshot>
  readonly ends: ReadonlyArray<Snapshot>
  readonly runs: ReadonlyArray<RecordedRun>
  /** The tree of each commit whose files are still kept. Equal trees are equal files. */
  readonly trees: ReadonlyMap<string, string>
}): ReadonlyArray<StoredRevision> => {
  const starts = new Map(options.starts.map((each) => [each.messageId, each]))
  const ends = new Map(options.ends.map((each) => [each.messageId, each]))
  const revisions: Array<StoredRevision> = []
  // A turn that changed nothing ended in the state it started from.
  const stateAfter = new Map<string, string>()
  let current: string | undefined
  let prompt = ""
  const push = (
    kind: ReplayRevision["kind"],
    snapshot: Snapshot,
    label: string,
    forkMessageId: string | null,
  ) => {
    const id =
      kind === "before_message" ? beforeId(snapshot.messageId) : afterId(snapshot.messageId)
    const available = options.trees.has(snapshot.commit)
    revisions.push({
      id,
      kind,
      messageId: snapshot.messageId,
      at: snapshot.createdAt,
      label,
      forkMessageId,
      latest: false,
      available,
      unavailableReason: available ? null : "Humanity no longer has the files of this point.",
      checks: [],
      commit: snapshot.commit,
      tree: options.trees.get(snapshot.commit) ?? snapshot.commit,
    })
    current = id
  }
  options.messages.forEach((message, index) => {
    if (message.content._tag === "user") {
      prompt = lineOf(message.content.text)
      const start = starts.get(message.id)
      if (start === undefined) current = undefined
      else push("before_message", start, `Before “${prompt}”`, message.id)
    }
    if (message.content._tag !== "result") return
    const end = ends.get(message.id)
    if (end !== undefined) {
      const next = options.messages.slice(index + 1).find((each) => each.content._tag === "user")
      const start = next === undefined ? undefined : starts.get(next.id)
      const treeOf = (commit: string) => options.trees.get(commit) ?? commit
      const same = start !== undefined && treeOf(start.commit) === treeOf(end.commit)
      push("after_turn", end, `After “${prompt}”`, same ? start.messageId : null)
    }
    if (current !== undefined) stateAfter.set(message.id, current)
  })
  const checks = new Map<string, Array<RevisionCheck>>()
  for (const run of options.runs) {
    // A run in the middle of a turn saw files Humanity kept no copy of.
    const at = run.messageId === null ? undefined : stateAfter.get(run.messageId)
    if (at === undefined || run.endedAt === null || !run.steady) continue
    const found = checks.get(at) ?? []
    run.suites.forEach((suite, index) => {
      const result = run.results[index]
      if (result === undefined) return
      found.push({
        runId: run.id,
        suite: suite.name,
        definition: suite.definition,
        outcome: result.outcome,
        trigger: run.trigger,
        at: run.startedAt,
        terminalId: result.terminalId,
        output: result.output,
      })
    })
    checks.set(at, found)
  }
  return revisions.map((revision, index) => ({
    ...revision,
    latest: index === revisions.length - 1,
    checks: checks.get(revision.id) ?? [],
  }))
}

export const timelineOf = (options: {
  readonly messages: ReadonlyArray<ChatMessage>
  readonly toolCalls: ReadonlyArray<ToolCall>
  readonly decisions: ReadonlyArray<DecisionRecord>
  readonly runs: ReadonlyArray<RecordedRun>
  readonly captures: ReadonlyArray<Capture>
  readonly changes: ReadonlyArray<TurnChanges>
  readonly revisions: ReadonlyArray<ReplayRevision>
}): ReadonlyArray<ReplayEntry> => {
  const entries: Array<ReplayEntry> = []
  const restorable = new Set(
    options.revisions.filter((each) => each.available).map((each) => each.id),
  )
  const changes = new Map(options.changes.map((each) => [each.messageId, each]))
  const messageOfCall = new Map(
    options.messages.flatMap((message) =>
      message.content._tag === "assistant"
        ? message.content.blocks.flatMap((block) =>
            block._tag === "tool_use" ? [[block.toolUseId, message.id] as const] : [],
          )
        : [],
    ),
  )
  const push = (entry: Pick<ReplayEntry, "id" | "kind" | "at" | "title"> & Partial<ReplayEntry>) =>
    entries.push({
      detail: null,
      tone: "neutral",
      messageId: null,
      terminalId: null,
      captureId: null,
      revisionId: null,
      ...entry,
    })
  const kept = (id: string) => (restorable.has(id) ? id : null)

  for (const message of options.messages) {
    const { content, id } = message
    const base = { id: `message:${id}`, at: message.createdAt, messageId: id }
    switch (content._tag) {
      case "user":
        push({
          ...base,
          kind: "prompt",
          title: lineOf(content.text),
          revisionId: kept(beforeId(id)),
        })
        break
      case "result": {
        const changed = changes.get(id)
        push({
          ...base,
          kind: "turn",
          title: content.isError
            ? "The turn failed"
            : content.subtype === "success"
              ? "The turn ended"
              : "The turn stopped",
          detail:
            content.isError && content.text !== null
              ? lineOf(content.text)
              : changed === undefined
                ? "No file changed"
                : `${changed.files} ${changed.files === 1 ? "file" : "files"} changed, +${changed.additions} −${changed.deletions}`,
          tone: content.isError ? "bad" : "neutral",
          revisionId: kept(afterId(id)),
        })
        break
      }
      case "notice":
        push({
          ...base,
          kind: "notice",
          title: lineOf(content.text),
          tone:
            content.level === "error" ? "bad" : content.level === "warning" ? "warning" : "neutral",
        })
        break
      case "provider_switch":
        push({
          ...base,
          kind: "notice",
          title:
            content.fresh === true
              ? "Started a fresh session"
              : `Moved from ${PROVIDER_NAMES[content.from]} to ${PROVIDER_NAMES[content.to]}`,
        })
        break
      case "rewind":
        push({
          ...base,
          kind: "checkpoint",
          title: content.conversation ? "Rewound the conversation" : "Restored earlier files",
          detail: `${content.restored} ${content.restored === 1 ? "file" : "files"} restored`,
        })
        break
      case "cli_handoff":
        push({
          ...base,
          kind: "notice",
          title: content.back
            ? `Came back from the ${PROVIDER_NAMES[content.provider]} CLI`
            : `Continued in the ${PROVIDER_NAMES[content.provider]} CLI`,
        })
        break
      default:
        break
    }
  }
  for (const call of options.toolCalls) {
    push({
      id: `tool:${call.toolUseId}`,
      kind: editedPathsOf(call.toolName, call.input).length > 0 ? "edit" : "tool",
      at: call.startedAt,
      title: lineOf(activityOf(call.toolName, call.input)),
      detail:
        call.status === "running"
          ? "It did not finish"
          : call.status === "failed"
            ? lineOf(call.output?.content ?? "Failed")
            : call.status === "denied"
              ? "Denied"
              : null,
      tone: call.status === "failed" ? "bad" : call.status === "succeeded" ? "neutral" : "warning",
      messageId: messageOfCall.get(call.toolUseId) ?? null,
    })
  }
  for (const decision of options.decisions) {
    if (decision.decidedBy === "mode" && decision.decision === "allow") continue
    push({
      id: `decision:${decision.id}`,
      kind: "decision",
      at: decision.createdAt,
      title: `${decision.decision === "allow" ? "Allowed" : "Denied"}: ${lineOf(decision.summary)}`,
      detail: decision.message,
      tone: decision.decision === "allow" ? "good" : "warning",
    })
  }
  for (const run of options.runs) {
    run.suites.forEach((suite, index) => {
      const result = run.results[index]
      push({
        id: `checks:${run.id}:${index}`,
        kind: "checks",
        at: run.endedAt ?? run.startedAt,
        title: result === undefined ? `${suite.name} did not finish` : describeChecksResult(result),
        tone:
          result?.outcome === "passed" ? "good" : result?.outcome === "failed" ? "bad" : "warning",
        messageId: run.messageId,
        terminalId: result?.terminalId ?? null,
      })
    })
  }
  for (const capture of options.captures) {
    push({
      id: `capture:${capture.id}`,
      kind: "capture",
      at: capture.createdAt,
      title: capture.label,
      detail: capture.frame.url,
      captureId: capture.id,
    })
  }
  return entries.toSorted((a, b) => a.at.localeCompare(b.at))
}
