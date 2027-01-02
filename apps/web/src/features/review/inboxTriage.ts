import {
  type Approval,
  forgeCall,
  setupCall,
  isProtectedPath,
  outsidePathOf,
  type PendingConfirmation,
  parseMcpToolName,
  parseQuestions,
  planIn,
  PREVIEW_ACT_TOOL,
  PREVIEW_EVALUATE_TOOL,
  type Project,
  QUESTION_TOOL,
  type Session,
  sensitivePathNamed,
  effectiveSettingsOf,
} from "@humanity/contracts"

export interface InboxThread {
  readonly session: Session
  readonly project: Project | undefined
  readonly approvals: ReadonlyArray<Approval>
}

const sessionOf = (approval: Approval): string =>
  approval._tag === "change" ? approval.change.sessionId : approval.confirmation.sessionId

export const inboxThreads = (
  approvals: ReadonlyArray<Approval>,
  sessions: ReadonlyArray<Session>,
  projects: ReadonlyArray<Project>,
): ReadonlyArray<InboxThread> => {
  const byId = new Map(sessions.map((session) => [session.id as string, session]))
  const projectOf = new Map(projects.map((project) => [project.id as string, project]))
  const grouped = new Map<string, Array<Approval>>()
  for (const approval of approvals) {
    const id = sessionOf(approval)
    if (!byId.has(id)) continue
    grouped.set(id, [...(grouped.get(id) ?? []), approval])
  }
  return [...grouped.entries()].flatMap(([id, list]) => {
    const session = byId.get(id)
    return session === undefined
      ? []
      : [{ session, project: projectOf.get(session.projectId), approvals: list }]
  })
}

const planOf = ({ toolName, input }: PendingConfirmation) => planIn(toolName, input)

export type FlagReason =
  | "question"
  | "plan"
  | "protected"
  | "outside"
  | "later"
  | "kept"
  | "value"
  | "sensitive"
  | "secrets"

export const FLAG_TEXT: Readonly<Record<FlagReason, string>> = {
  question: "a question only you can answer",
  plan: "a plan to read before the work starts",
  protected: "a file that makes things run",
  outside: "a file outside the thread's folder",
  value: "a secret only you can enter",
  later: "something that runs later without asking",
  kept: "a server or preset you turned off or would lose",
  sensitive: "a sensitive file",
  secrets: "a commit or push that carries a secret",
}

export const flagOf = (
  approval: Approval,
  sensitivePatterns: ReadonlyArray<string>,
  folder: string,
): FlagReason | undefined => {
  if (approval._tag === "change") {
    const { change } = approval
    if (isProtectedPath(change.filePath)) return "protected"
    return sensitivePathNamed(
      sensitivePatterns,
      change.toolName,
      { file_path: change.filePath },
      folder,
    ) === undefined
      ? undefined
      : "sensitive"
  }
  const { confirmation } = approval
  if (confirmation.toolName === QUESTION_TOOL) return "question"
  if (planOf(confirmation) !== undefined) return "plan"
  if ((confirmation.secrets?.length ?? 0) > 0) return "secrets"
  if (outsidePathOf(confirmation.toolName, confirmation.input) !== undefined) return "outside"
  const setup = setupCall(confirmation.toolName, confirmation.input)
  if (setup?.onlyHuman === true) return "value"
  if (setup?.guard === "always") return "kept"
  if (setup?.guard === "later") return "later"
  return sensitivePathNamed(
    sensitivePatterns,
    confirmation.toolName,
    confirmation.input,
    folder,
  ) === undefined
    ? undefined
    : "sensitive"
}

export const bulkPlan = (
  thread: InboxThread,
): {
  readonly allow: ReadonlyArray<Approval>
  readonly flagged: ReadonlyArray<{ readonly approval: Approval; readonly reason: FlagReason }>
} => {
  const patterns =
    thread.project === undefined ? [] : effectiveSettingsOf(thread.project).sensitivePaths
  const allow: Array<Approval> = []
  const flagged: Array<{ readonly approval: Approval; readonly reason: FlagReason }> = []
  for (const approval of thread.approvals) {
    const reason = flagOf(approval, patterns, thread.session.worktreePath)
    if (reason === undefined) allow.push(approval)
    else flagged.push({ approval, reason })
  }
  return { allow, flagged }
}

export const nextIndex = (current: number, count: number, step: 1 | -1): number =>
  count === 0 ? 0 : Math.min(count - 1, Math.max(0, current + step))

export interface Selection {
  readonly key: string | undefined
  readonly index: number
}

/** Stays on the request on screen as others come and go. Once it is answered, the next takes its place. */
export const positionOf = (keys: ReadonlyArray<string>, selection: Selection): number => {
  const found = selection.key === undefined ? -1 : keys.indexOf(selection.key)
  return found >= 0 ? found : Math.max(0, Math.min(selection.index, keys.length - 1))
}

const asPageAct = ({ toolName, input }: PendingConfirmation): string | undefined => {
  const field =
    toolName === PREVIEW_ACT_TOOL
      ? "description"
      : toolName === PREVIEW_EVALUATE_TOOL
        ? "script"
        : undefined
  if (field === undefined || typeof input !== "object" || input === null) return undefined
  const about = (input as Readonly<Record<string, unknown>>)[field]
  return typeof about === "string" ? about : undefined
}

const namedCall = (toolName: string, input: unknown) =>
  forgeCall(toolName, input) ?? setupCall(toolName, input)

export const approvalTitle = (approval: Approval): string => {
  if (approval._tag === "change") return approval.change.filePath
  const plan = planOf(approval.confirmation)
  if (plan !== undefined) return plan.title
  const input = approval.confirmation.input
  const forge = namedCall(approval.confirmation.toolName, input)
  if (forge !== undefined) {
    return forge.about === undefined ? forge.asks : `${forge.asks}: ${forge.about}`
  }
  const command =
    typeof input === "object" && input !== null
      ? (input as Record<string, unknown>)["command"]
      : undefined
  if (typeof command === "string") return command
  const about = asPageAct(approval.confirmation)
  return about ?? approval.confirmation.toolName
}

export type RequestKind = "change" | "question" | "plan" | "command" | "tool"

export interface RequestLine {
  readonly kind: RequestKind
  readonly word: string
  readonly detail: string
}

const lastSegment = (path: string) => path.slice(path.lastIndexOf("/") + 1)

/** One line for a list: what is asked, then about what. */
export const requestLine = (approval: Approval): RequestLine => {
  if (approval._tag === "change")
    return { kind: "change", word: "Change", detail: lastSegment(approval.change.filePath) }
  const { toolName } = approval.confirmation
  if (toolName === QUESTION_TOOL)
    return {
      kind: "question",
      word: "Asks",
      detail: parseQuestions(approval.confirmation.input)?.[0]?.question ?? "A question for you",
    }
  const title = approvalTitle(approval)
  const forge = namedCall(toolName, approval.confirmation.input)
  if (forge !== undefined) {
    return { kind: "tool", word: forge.asks, detail: forge.about ?? "" }
  }
  if (planOf(approval.confirmation) !== undefined)
    return { kind: "plan", word: "Plan", detail: title }
  if (title !== toolName)
    return { kind: "command", word: "Command", detail: title.split("\n")[0] ?? title }
  const mcp = parseMcpToolName(toolName)
  return {
    kind: "tool",
    word: "Command",
    detail: mcp === undefined ? toolName : `${mcp.server} / ${mcp.tool}`,
  }
}
