import {
  type Approval,
  parseQuestions,
  plural,
  QUESTION_TOOL,
  type Session,
  type ThreadTelemetry,
} from "@humanity/contracts"
import { approvalTitle, requestLine, type RequestKind } from "@/features/review/inboxTriage"
import { shortPath } from "@/features/tools/inputs"
import { type NowKind, type ThreadNow, threadNow } from "./threadNow.ts"

const SHOWN = 5

export interface CardList<Item> {
  readonly shown: ReadonlyArray<Item>
  readonly more: number
}

export interface CardRequest {
  readonly kind: RequestKind
  readonly text: string
}

export interface CardChanges {
  readonly files: number
  readonly additions: number
  readonly deletions: number
  readonly paths: CardList<string>
}

export interface ThreadCardFacts {
  readonly line: ThreadNow | undefined
  readonly label: string | undefined
  readonly details: ReadonlyArray<string>
  readonly requests: CardList<CardRequest>
  readonly mixed: boolean
  readonly changes: CardChanges | undefined
}

const listed = <Item>(items: ReadonlyArray<Item>, total = items.length): CardList<Item> => {
  const shown = items.slice(0, SHOWN)
  return { shown, more: total - shown.length }
}

const requestTexts = (approval: Approval, folder: string): ReadonlyArray<string> => {
  if (approval._tag === "change") return [shortPath(approval.change.filePath, folder)]
  const { toolName, input } = approval.confirmation
  const questions = toolName === QUESTION_TOOL ? parseQuestions(input) : undefined
  if (questions !== undefined && questions.length > 0)
    return questions.map(({ question }) => question)
  const { kind, detail } = requestLine(approval)
  return [kind === "command" ? approvalTitle(approval) : detail]
}

const cardRequests = (approvals: ReadonlyArray<Approval>, folder: string) => {
  const found = approvals.flatMap((approval) => {
    const { kind } = requestLine(approval)
    return requestTexts(approval, folder).map((text): CardRequest => ({ kind, text }))
  })
  return found.filter(
    ({ kind, text }, index) =>
      found.findIndex((other) => other.kind === kind && other.text === text) === index,
  )
}

const REQUESTS: Readonly<Record<RequestKind, (count: number) => string>> = {
  change: (count) => `${plural(count, "change")} to allow`,
  command: (count) => `${plural(count, "command")} to allow`,
  tool: (count) => `${plural(count, "tool call")} to allow`,
  question: () => "Asks you",
  plan: () => "Plan to read",
}

const LABELS: Readonly<Record<NowKind, string>> = {
  change: "Needs input",
  command: "Needs input",
  question: "Needs input",
  plan: "Needs input",
  working: "Working",
  agents: "Waiting for agents",
  stuck: "Stuck",
  error: "Stopped with an error",
  checks: "Checks failed",
  review: "Ready to review",
  merging: "Waiting to merge",
  later: "Not started",
  limit: "Plan limit reached",
  stopped: "Stopped",
  cli: "In the terminal",
  merged: "Merged",
}

const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

const ownChanges = (telemetry: ThreadTelemetry | undefined): CardChanges | undefined => {
  const own = telemetry?.toReview
  if (own == null || own.files === 0) return undefined
  const { files, additions, deletions } = own
  const folder = telemetry?.diff
  return {
    files,
    additions,
    deletions,
    paths: folder?.files === files ? listed(folder.paths, files) : listed([]),
  }
}

const detailsOf = (
  line: ThreadNow,
  telemetry: ThreadTelemetry | undefined,
): ReadonlyArray<string> => {
  switch (line.kind) {
    case "working":
      return [
        ...(line.progress === undefined ? [] : [line.detail]),
        ...(telemetry?.activity == null ? [] : [telemetry.activity]),
      ]
    case "agents": {
      const agents = telemetry?.backgroundAgents ?? 0
      return agents === 0 ? [] : [`${plural(agents, "sub-agent")} in the background`]
    }
    case "review": {
      const { files = 0, commits = 0 } = telemetry?.toReview ?? {}
      return files === 0 && commits > 0 ? [`${plural(commits, "commit")} not merged`] : []
    }
    case "limit":
      return line.detail === "reached" ? [] : [sentence(line.detail)]
    case "stuck":
      return [line.detail]
    case "stopped":
    case "cli":
      return line.detail === "" ? [] : [sentence(line.detail)]
    default:
      return []
  }
}

export const cardFacts = (
  session: Session,
  telemetry: ThreadTelemetry | undefined,
  approvals: ReadonlyArray<Approval>,
  line = threadNow(session, telemetry, approvals),
): ThreadCardFacts => {
  const facts = { line, details: [], requests: listed([]), mixed: false, changes: undefined }
  if (line === undefined) {
    return { ...facts, label: undefined, changes: ownChanges(telemetry) }
  }
  if (session.status === "waiting_for_human") {
    const [first] = approvals
    if (first === undefined) return { ...facts, label: LABELS[line.kind] }
    const { kind } = requestLine(first)
    const mixed = approvals.some((approval) => requestLine(approval).kind !== kind)
    return {
      ...facts,
      label: mixed ? plural(approvals.length, "request") : REQUESTS[kind](approvals.length),
      requests: listed(cardRequests(approvals, session.worktreePath)),
      mixed,
    }
  }
  const { progress } = line
  return {
    ...facts,
    label:
      progress === undefined ? LABELS[line.kind] : `${progress.done} of ${progress.total} done`,
    details: detailsOf(line, telemetry),
    changes: ownChanges(telemetry),
  }
}
