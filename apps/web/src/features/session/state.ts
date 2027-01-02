import {
  type AgentCapabilities,
  type AgentCommand,
  type AgentComment,
  approvalKey,
  type ChatMessage,
  isPendingApproval,
  type PendingConfirmation,
  type ProposedChange,
  type QueuedMessage,
  RESTART_NOTICE,
  type RunningTask,
  type Session,
  type SessionEvent,
  type SessionStatus,
  type SessionUsage,
  type ThreadGoal,
  type TodoList,
  type ToolCall,
  type TranscriptApproval,
  type TranscriptPage,
  type TurnChanges,
} from "@humanity/contracts"

export interface SkillLoad {
  readonly toolUseId: string
  readonly skill: string
  readonly at: string
}

export interface SessionView {
  readonly goal?: ThreadGoal | null | undefined
  readonly capabilities?: AgentCapabilities | undefined
  readonly session: Session
  readonly messages: ReadonlyArray<ChatMessage>
  readonly hasEarlier: boolean
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly skills: ReadonlyArray<SkillLoad>
  readonly approvals: ReadonlyArray<TranscriptApproval>
  readonly draft: string
  readonly thinkingDraft: string
  readonly error: string | null
  readonly usage: SessionUsage
  readonly turnChanges: Readonly<Record<string, TurnChanges>>
  readonly queued: ReadonlyArray<QueuedMessage>
  readonly todos: TodoList | null
  readonly tasks: ReadonlyArray<RunningTask>
  readonly agentComments: ReadonlyArray<AgentComment>
  readonly suggestion: string | null
  readonly commands: ReadonlyArray<AgentCommand>
}

const byMessageId = (changes: ReadonlyArray<TurnChanges>) =>
  Object.fromEntries(changes.map((change) => [change.messageId, change]))

const byToolUseId = (toolCalls: ReadonlyArray<ToolCall>) =>
  Object.fromEntries(toolCalls.map((call) => [call.toolUseId, call]))

const skillsFrom = (toolCalls: ReadonlyArray<ToolCall>): Array<SkillLoad> =>
  toolCalls
    .filter((call) => call.toolName === "Skill")
    .map((call) => {
      const skill = (call.input as { readonly skill?: unknown } | null)?.skill
      return {
        toolUseId: call.toolUseId,
        skill: typeof skill === "string" ? skill : "unknown",
        at: call.startedAt,
      }
    })

const withStatus = (view: SessionView, status: SessionStatus): SessionView => ({
  ...view,
  session: { ...view.session, status },
})

const OUTPUT_LIMIT = 200_000

const appendOutput = (previous: string, text: string) =>
  text.length >= OUTPUT_LIMIT ? text.slice(-OUTPUT_LIMIT) : (previous + text).slice(-OUTPUT_LIMIT)

export const reduceSessionEvent = (
  view: SessionView | undefined,
  event: SessionEvent,
): SessionView | undefined => {
  if (event._tag === "Snapshot") {
    return {
      session: event.session,
      ...(event.goal ? { goal: event.goal } : {}),
      ...(event.capabilities ? { capabilities: event.capabilities } : {}),
      messages: event.messages,
      hasEarlier: event.hasEarlier,
      toolCalls: byToolUseId(event.toolCalls),
      skills: skillsFrom(event.toolCalls),
      approvals: event.approvals,
      draft: event.draft ?? "",
      thinkingDraft: event.thinkingDraft ?? "",
      error: null,
      usage: event.usage,
      turnChanges: byMessageId(event.turnChanges),
      queued: event.queued,
      todos: event.todos,
      tasks: event.tasks,
      agentComments: event.agentComments,
      suggestion: event.suggestion,
      commands: event.commands ?? [],
    }
  }
  if (view === undefined) return undefined

  switch (event._tag) {
    case "SessionStatusChanged": {
      const next = withStatus(view, event.status)
      const settled = event.status !== "running" && event.status !== "waiting_for_human"
      return {
        ...next,
        capabilities: event.capabilities ?? (settled ? undefined : next.capabilities),
        error: event.status === "error" ? event.error : null,
        draft: settled ? "" : next.draft,
        thinkingDraft: settled ? "" : next.thinkingDraft,
      }
    }
    case "GoalChanged":
      return { ...view, goal: event.goal }
    case "SessionUpdated":
      return { ...view, session: event.session }
    case "UsageUpdated":
      return { ...view, usage: event.usage }
    case "QueueChanged":
      return { ...view, queued: event.queued }
    case "TodosChanged":
      return { ...view, todos: event.todos }
    case "TasksChanged":
      return { ...view, tasks: event.tasks }
    case "AgentCommentsChanged":
      return { ...view, agentComments: event.comments }
    case "CommandsChanged":
      return { ...view, commands: event.commands }
    case "SuggestionChanged":
      return { ...view, suggestion: event.suggestion }
    case "TurnChangesRecorded":
      return {
        ...view,
        turnChanges: { ...view.turnChanges, [event.changes.messageId]: event.changes },
      }
    case "MessageUpdated":
      return {
        ...view,
        messages: view.messages.map((message) =>
          message.id === event.message.id ? event.message : message,
        ),
      }
    case "MessageRemoved":
      return {
        ...view,
        messages: view.messages.filter((message) => message.id !== event.messageId),
      }
    case "AgentMessage": {
      if (view.messages.some((message) => message.id === event.message.id)) return view
      const content = event.message.content
      const endsDraft =
        content._tag === "result" ||
        (content._tag === "assistant" &&
          content.parentToolUseId === null &&
          content.blocks.some((block) => block._tag === "text"))
      const endsThinking =
        content._tag === "result" ||
        (content._tag === "assistant" &&
          content.parentToolUseId === null &&
          content.blocks.some(
            (block) =>
              block._tag === "thinking" || block._tag === "text" || block._tag === "tool_use",
          ))
      return {
        ...view,
        messages: [...view.messages, event.message],
        draft: endsDraft ? "" : view.draft,
        thinkingDraft: endsThinking ? "" : view.thinkingDraft,
      }
    }
    case "TextDelta":
      return { ...view, draft: view.draft + event.text, thinkingDraft: "" }
    case "ThinkingDelta":
      return { ...view, thinkingDraft: view.thinkingDraft + event.text }
    case "ToolOutputDelta": {
      const existing = view.toolCalls[event.toolUseId]
      if (existing === undefined || existing.status !== "running") return view
      const content = appendOutput(existing.output?.content ?? "", event.text)
      return {
        ...view,
        toolCalls: {
          ...view.toolCalls,
          [event.toolUseId]: {
            ...existing,
            output: { toolUseId: existing.toolUseId, content, isError: false },
          },
        },
      }
    }
    case "ToolCallStarted":
    case "ToolCallFinished":
      return {
        ...view,
        toolCalls: { ...view.toolCalls, [event.toolCall.toolUseId]: event.toolCall },
      }
    case "ApprovalRequested":
    case "ApprovalResolved": {
      const key = approvalKey(event.approval)
      const exists = view.approvals.some((approval) => approvalKey(approval) === key)
      return {
        ...view,
        approvals: exists
          ? view.approvals.map((approval) =>
              approvalKey(approval) === key ? event.approval : approval,
            )
          : [...view.approvals, event.approval],
      }
    }
    case "SkillLoaded":
      return view.skills.some((skill) => skill.toolUseId === event.toolUseId)
        ? view
        : {
            ...view,
            skills: [
              ...view.skills,
              { toolUseId: event.toolUseId, skill: event.skill, at: event.at },
            ],
          }
  }
}

export const reduceSessionEvents = (
  view: SessionView | undefined,
  events: ReadonlyArray<SessionEvent>,
): SessionView | undefined => {
  if (events.length === 0) return view
  if (events.length === 1) return reduceSessionEvent(view, events[0]!)

  let current = view
  // Mutable draft copies allocated lazily only when mutated in this batch.
  let nextToolCalls: Record<string, ToolCall> | undefined
  let nextMessages: Array<ChatMessage> | undefined
  let messageIds: Set<string> | undefined
  let nextDraft: string | undefined
  let nextThinkingDraft: string | undefined
  let dirty = false

  const flush = () => {
    if (!dirty || current === undefined) return
    current = {
      ...current,
      ...(nextMessages === undefined ? {} : { messages: nextMessages }),
      ...(nextToolCalls === undefined ? {} : { toolCalls: nextToolCalls }),
      ...(nextDraft === undefined ? {} : { draft: nextDraft }),
      ...(nextThinkingDraft === undefined ? {} : { thinkingDraft: nextThinkingDraft }),
    }
    nextToolCalls = undefined
    nextMessages = undefined
    messageIds = undefined
    nextDraft = undefined
    nextThinkingDraft = undefined
    dirty = false
  }

  for (let i = 0; i < events.length; i++) {
    const event = events[i]!
    if (event._tag === "Snapshot") {
      nextToolCalls = undefined
      nextMessages = undefined
      messageIds = undefined
      nextDraft = undefined
      nextThinkingDraft = undefined
      dirty = false
      current = reduceSessionEvent(current, event)
      continue
    }
    if (current === undefined) continue

    switch (event._tag) {
      case "TextDelta":
        nextDraft = (nextDraft ?? current.draft) + event.text
        nextThinkingDraft = ""
        dirty = true
        break
      case "ThinkingDelta":
        nextThinkingDraft = (nextThinkingDraft ?? current.thinkingDraft) + event.text
        dirty = true
        break
      case "ToolOutputDelta": {
        const calls = nextToolCalls ?? current.toolCalls
        const existing = calls[event.toolUseId]
        if (existing === undefined || existing.status !== "running") break
        if (nextToolCalls === undefined) nextToolCalls = { ...current.toolCalls }
        // Only the last OUTPUT_LIMIT characters survive. Avoid repeatedly copying the tail.
        const start = i
        while (i + 1 < events.length) {
          const next = events[i + 1]!
          if (next._tag !== "ToolOutputDelta" || next.toolUseId !== event.toolUseId) break
          i++
        }
        let text = event.text
        if (i > start) {
          const chunks: string[] = []
          let remaining = OUTPUT_LIMIT
          for (let j = i; j >= start && remaining > 0; j--) {
            const part = events[j]!
            if (part._tag !== "ToolOutputDelta") break
            chunks.push(part.text.slice(-remaining))
            remaining -= part.text.length
          }
          text = chunks.reverse().join("")
        }
        const content = appendOutput(existing.output?.content ?? "", text)
        nextToolCalls[event.toolUseId] = {
          ...existing,
          output: { toolUseId: existing.toolUseId, content, isError: false },
        }
        dirty = true
        break
      }
      case "ToolCallStarted":
      case "ToolCallFinished": {
        if (nextToolCalls === undefined) nextToolCalls = { ...current.toolCalls }
        nextToolCalls[event.toolCall.toolUseId] = event.toolCall
        dirty = true
        break
      }
      case "AgentMessage": {
        const list = nextMessages ?? current.messages
        if (messageIds === undefined) {
          messageIds = new Set<string>()
          for (let j = 0; j < list.length; j++) messageIds.add(list[j]!.id)
        }
        if (messageIds.has(event.message.id)) break
        if (nextMessages === undefined) nextMessages = [...current.messages]
        nextMessages.push(event.message)
        messageIds.add(event.message.id)
        const content = event.message.content
        const endsDraft =
          content._tag === "result" ||
          (content._tag === "assistant" &&
            content.parentToolUseId === null &&
            content.blocks.some((block) => block._tag === "text"))
        const endsThinking =
          content._tag === "result" ||
          (content._tag === "assistant" &&
            content.parentToolUseId === null &&
            content.blocks.some(
              (block) =>
                block._tag === "thinking" || block._tag === "text" || block._tag === "tool_use",
            ))
        if (endsDraft) nextDraft = ""
        if (endsThinking) nextThinkingDraft = ""
        dirty = true
        break
      }
      default:
        flush()
        current = reduceSessionEvent(current, event)
        break
    }
  }
  flush()
  return current
}

export interface EarlierPages {
  readonly attachedTo: string
  readonly messages: ReadonlyArray<ChatMessage>
  readonly toolCalls: Readonly<Record<string, ToolCall>>
  readonly hasEarlier: boolean
}

export const addEarlierPage = (
  pages: EarlierPages | undefined,
  attachedTo: string,
  page: TranscriptPage,
): EarlierPages => {
  const kept = pages?.attachedTo === attachedTo ? pages : undefined
  return {
    attachedTo,
    messages: [...page.messages, ...(kept?.messages ?? [])],
    toolCalls: { ...byToolUseId(page.toolCalls), ...kept?.toolCalls },
    hasEarlier: page.hasEarlier,
  }
}

export const joinEarlier = (
  view: Pick<SessionView, "messages" | "toolCalls" | "hasEarlier">,
  pages: EarlierPages | undefined,
): Pick<SessionView, "messages" | "toolCalls" | "hasEarlier"> => {
  if (pages === undefined || pages.attachedTo !== view.messages[0]?.id) return view
  return {
    messages: [...pages.messages, ...view.messages],
    toolCalls: { ...pages.toolCalls, ...view.toolCalls },
    hasEarlier: pages.hasEarlier,
  }
}

export const stripSessionDrafts = (view: SessionView): SessionView =>
  view.draft === "" && view.thinkingDraft === "" ? view : { ...view, draft: "", thinkingDraft: "" }

export const threadNames = (ids: ReadonlyArray<string>, sessions: ReadonlyArray<Session>): string =>
  ids
    .map((id) => {
      const title = sessions.find((session) => session.id === id)?.title
      return title === undefined ? "a deleted thread" : `“${title}”`
    })
    .join(" and ")

export const stoppedByRestart = ({
  session,
  messages,
}: Pick<SessionView, "session" | "messages">): boolean => {
  const last = messages.at(-1)?.content
  return session.status === "interrupted" && last?._tag === "notice" && last.text === RESTART_NOTICE
}

export const isBusy = (status: SessionStatus): boolean =>
  status === "running" || status === "waiting_for_human"

export const pendingChanges = (
  approvals: ReadonlyArray<TranscriptApproval>,
): Array<ProposedChange> =>
  approvals.flatMap((approval) =>
    approval._tag === "change" && approval.change.status === "pending" && "hunks" in approval.change
      ? [approval.change]
      : [],
  )

export const pendingConfirmations = (
  approvals: ReadonlyArray<TranscriptApproval>,
): Array<PendingConfirmation> =>
  approvals.flatMap((approval) =>
    approval._tag === "confirmation" && isPendingApproval(approval) ? [approval.confirmation] : [],
  )

export const approvalsByToolUse = (
  approvals: ReadonlyArray<TranscriptApproval>,
): ReadonlyMap<string, TranscriptApproval> =>
  new Map(
    approvals.map((approval) => [
      approval._tag === "change" ? approval.change.toolUseId : approval.confirmation.toolUseId,
      approval,
    ]),
  )
