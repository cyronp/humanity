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
import { type NowKind, threadNow } from "./threadNow.ts"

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
  readonly kind: NowKind | undefined
  readonly label: string | undefined
  readonly detail: string | undefined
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

const isRequest = (kind: NowKind): kind is RequestKind => kind in REQUESTS

const LABELS: Readonly<Record<Exclude<NowKind, RequestKind>, string>> = {
  input: "Needs input",
  working: "Working",
  error: "Stopped with an error",
  checks: "Checks failed",
  review: "Ready to review",
  merging: "Waiting to merge",
  later: "Not started",
}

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

export const cardFacts = (
  session: Session,
  telemetry: ThreadTelemetry | undefined,
  approvals: ReadonlyArray<Approval>,
): ThreadCardFacts => {
  const kind = threadNow(session, telemetry, approvals)?.kind
  const facts = { kind, detail: undefined, requests: listed([]), mixed: false, changes: undefined }
  if (kind === "input") return { ...facts, label: LABELS.input }
  if (kind !== undefined && isRequest(kind)) {
    const mixed = approvals.some((approval) => requestLine(approval).kind !== kind)
    return {
      ...facts,
      label: mixed ? plural(approvals.length, "request") : REQUESTS[kind](approvals.length),
      requests: listed(cardRequests(approvals, session.worktreePath)),
      mixed,
    }
  }
  const changes = ownChanges(telemetry)
  const agents = telemetry?.backgroundAgents ?? 0
  const commits = telemetry?.toReview?.commits ?? 0
  const detail =
    kind === "working"
      ? session.status === "running"
        ? (telemetry?.activity ?? undefined)
        : `${plural(agents, "sub-agent")} in the background`
      : kind === "review" && changes === undefined && commits > 0
        ? `${plural(commits, "commit")} not merged`
        : undefined
  return { ...facts, label: kind === undefined ? undefined : LABELS[kind], detail, changes }
}
