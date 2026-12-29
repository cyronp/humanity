import { Effect, Schema } from "effect"
import { groupBy } from "../groupBy.ts"
import { ProjectId } from "./Project.ts"
import { AgentProvider } from "./Provider.ts"
import { ReasoningEffort, SessionId } from "./Session.ts"

export const TASK_CATEGORIES = [
  "frontend",
  "backend",
  "debugging",
  "tests",
  "refactoring",
  "docs",
  "other",
] as const
export const TaskCategory = Schema.Literals(TASK_CATEGORIES)
export type TaskCategory = typeof TaskCategory.Type

export const TASK_CATEGORY_LABELS: Readonly<Record<TaskCategory, string>> = {
  frontend: "Frontend",
  backend: "Backend",
  debugging: "Debugging",
  tests: "Tests",
  refactoring: "Refactoring",
  docs: "Docs",
  other: "Other",
}

const CATEGORY_WORDS: ReadonlyArray<readonly [TaskCategory, RegExp]> = [
  [
    "debugging",
    /\b(bugs?|debug|crash(?:es|ed)?|broken|regression|error|exception|stack ?trace|fix(?:es)?|failing|why (?:does|is|do))\b/i,
  ],
  ["tests", /\b(tests?|specs?|coverage|vitest|jest|playwright|e2e|unit tests?)\b/i],
  [
    "refactoring",
    /\b(refactor|clean ?up|simplify|rename|extract|deduplicate|restructure|split)\b/i,
  ],
  ["docs", /\b(docs?|documentation|readme|changelog|comments?)\b/i],
  [
    "frontend",
    /\b(ui|css|tailwind|react|component|button|layout|page|dialog|modal|theme|responsive|style|frontend|screen)\b/i,
  ],
  [
    "backend",
    /\b(api|endpoint|server|database|sql|migration|query|backend|auth|daemon|service|cache|queue)\b/i,
  ],
]

/** A first guess from the words of the prompt. The human can change it. */
export const guessTaskCategory = (prompt: string): TaskCategory => {
  const text = prompt.slice(0, 2_000)
  let best: TaskCategory = "other"
  let most = 0
  for (const [category, pattern] of CATEGORY_WORDS) {
    const count = [...text.matchAll(new RegExp(pattern.source, "gi"))].length
    if (count > most) {
      best = category
      most = count
    }
  }
  return best
}

export const AttemptKind = Schema.Literals(["single", "mixed", "combined", "forked", "imported"])
export type AttemptKind = typeof AttemptKind.Type

export const FirstEvaluation = Schema.Literals(["pending", "passed", "failed", "incomplete"])
export type FirstEvaluation = typeof FirstEvaluation.Type

export const Attempt = Schema.Struct({
  sessionId: SessionId,
  projectId: ProjectId,
  title: Schema.String,
  groupId: Schema.NullOr(Schema.String),
  kind: AttemptKind,
  provider: AgentProvider,
  /** The one that answered, as its provider names it. */
  model: Schema.NullOr(Schema.String),
  /** The one picked for the thread. Null is the default of its provider. */
  requested: Schema.NullOr(Schema.String),
  effort: Schema.NullOr(ReasoningEffort),
  category: TaskCategory,
  categoryEdited: Schema.Boolean,
  submittedAt: Schema.String,
  first: FirstEvaluation,
  firstAt: Schema.NullOr(Schema.String),
  verifiedAt: Schema.NullOr(Schema.String),
  waitingMs: Schema.Number,
  tokens: Schema.Number,
  costUsd: Schema.NullOr(Schema.Number),
  excluded: Schema.Boolean,
})
export type Attempt = typeof Attempt.Type

export const Selection = Schema.Struct({
  groupId: Schema.String,
  state: Schema.Literals(["single", "combined", "undone", "undecided"]),
  sessionId: Schema.NullOr(Schema.String),
  decidedAt: Schema.NullOr(Schema.String),
  /** The runs that finished with a comparable evaluation. */
  completed: Schema.Array(Schema.String),
})
export type Selection = typeof Selection.Type

export const OutcomeHistory = Schema.Struct({
  attempts: Schema.Array(Attempt),
  selections: Schema.Array(Selection),
})
export type OutcomeHistory = typeof OutcomeHistory.Type

export const ModelIntelligencePreferences = Schema.Struct({
  /** Keep outcomes of new threads. */
  collect: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(true))),
})
export type ModelIntelligencePreferences = typeof ModelIntelligencePreferences.Type

export const DEFAULT_MODEL_INTELLIGENCE: ModelIntelligencePreferences = {
  collect: true,
}

export interface OutcomeFilter {
  readonly projectId?: string | undefined
  readonly category?: TaskCategory | undefined
  readonly provider?: AgentProvider | undefined
  readonly model?: string | undefined
  readonly effort?: ReasoningEffort | "default" | undefined
  readonly from?: string | undefined
  readonly to?: string | undefined
}

export interface ModelOutcome {
  readonly key: string
  readonly provider: AgentProvider
  readonly model: string | null
  readonly requested: string | null
  readonly effort: ReasoningEffort | null
  readonly attempts: number
  readonly evaluated: number
  readonly passedFirst: number
  readonly incomplete: number
  readonly verified: number
  readonly unfinished: number
  readonly medianVerifiedMs: number | null
  readonly medianWaitingMs: number | null
  readonly comparedGroups: number
  readonly chosen: number
  readonly tokens: number
  readonly costUsd: number | null
  readonly costCoverage: number
  readonly sessions: ReadonlyArray<string>
}

export interface OutcomeSummary {
  readonly models: ReadonlyArray<ModelOutcome>
  /** Work no single model can be credited with. */
  readonly separate: {
    readonly mixed: number
    readonly combined: number
    readonly forked: number
    readonly imported: number
    readonly excluded: number
  }
  readonly decisions: {
    readonly single: number
    readonly combined: number
    readonly undone: number
    readonly undecided: number
  }
}

const median = (values: ReadonlyArray<number>): number | null => {
  if (values.length === 0) return null
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const high = sorted[middle] ?? 0
  return sorted.length % 2 === 1 ? high : ((sorted[middle - 1] ?? 0) + high) / 2
}

export const modelOutcomeKey = (of: {
  readonly provider: AgentProvider
  readonly model: string | null
  readonly effort: ReasoningEffort | null
}): string => [of.provider, of.model ?? "", of.effort ?? ""].join("|")

export const matchesOutcomeFilter = (attempt: Attempt, filter: OutcomeFilter): boolean =>
  (filter.projectId === undefined || attempt.projectId === filter.projectId) &&
  (filter.category === undefined || attempt.category === filter.category) &&
  (filter.provider === undefined || attempt.provider === filter.provider) &&
  (filter.model === undefined || (attempt.model ?? "") === filter.model) &&
  (filter.effort === undefined || (attempt.effort ?? "default") === filter.effort) &&
  (filter.from === undefined || attempt.submittedAt >= filter.from) &&
  (filter.to === undefined || attempt.submittedAt < filter.to)

const oncePerThread = (attempts: ReadonlyArray<Attempt>): ReadonlyArray<Attempt> =>
  [
    ...new Map(attempts.toReversed().map((attempt) => [attempt.sessionId, attempt])).values(),
  ].toReversed()

export const summarizeOutcomes = (
  history: OutcomeHistory,
  filter: OutcomeFilter = {},
): OutcomeSummary => {
  const all = oncePerThread(history.attempts).filter((each) => matchesOutcomeFilter(each, filter))
  const counted = all.filter((each) => !each.excluded)
  const own = counted.filter((each) => each.kind === "single")
  const byModel = groupBy(own, modelOutcomeKey)
  const ofSession = new Map(own.map((each) => [each.sessionId as string, each]))
  const inFilter = new Set(counted.map((each) => each.groupId).filter((id) => id !== null))
  const selections = history.selections.filter((each) => inFilter.has(each.groupId))

  const models = [...byModel].map(([key, attempts]): ModelOutcome => {
    const [first] = attempts
    const evaluated = attempts.filter((each) => each.first === "passed" || each.first === "failed")
    const verified = attempts.filter((each) => each.verifiedAt !== null)
    const priced = attempts.filter((each) => each.costUsd !== null)
    // A model counts once in a group, however many of its runs took part.
    const groups = selections.filter(
      (each) =>
        each.state === "single" &&
        each.completed.some((id) => {
          const attempt = ofSession.get(id)
          return attempt !== undefined && modelOutcomeKey(attempt) === key
        }),
    )
    const chosen = groups.filter((each) => {
      const attempt = each.sessionId === null ? undefined : ofSession.get(each.sessionId)
      return attempt !== undefined && modelOutcomeKey(attempt) === key
    })
    return {
      key,
      provider: first!.provider,
      model: first!.model,
      requested: attempts.at(-1)!.requested,
      effort: first!.effort,
      attempts: attempts.length,
      evaluated: evaluated.length,
      passedFirst: evaluated.filter((each) => each.first === "passed").length,
      incomplete: attempts.length - evaluated.length,
      verified: verified.length,
      unfinished: attempts.length - verified.length,
      medianVerifiedMs: median(
        verified.map((each) =>
          Math.max(0, Date.parse(each.verifiedAt ?? "") - Date.parse(each.submittedAt)),
        ),
      ),
      medianWaitingMs: median(verified.map((each) => each.waitingMs)),
      comparedGroups: groups.length,
      chosen: chosen.length,
      tokens: attempts.reduce((sum, each) => sum + each.tokens, 0),
      costUsd:
        priced.length === 0 ? null : priced.reduce((sum, each) => sum + (each.costUsd ?? 0), 0),
      costCoverage: priced.length,
      sessions: attempts.map((each) => each.sessionId),
    }
  })
  const ofKind = (kind: AttemptKind) => counted.filter((each) => each.kind === kind).length
  const decided = (state: Selection["state"]) =>
    selections.filter((each) => each.state === state).length
  return {
    models: models.toSorted((a, b) => b.evaluated - a.evaluated || b.attempts - a.attempts),
    separate: {
      mixed: ofKind("mixed"),
      combined: ofKind("combined"),
      forked: ofKind("forked"),
      imported: ofKind("imported"),
      excluded: all.length - counted.length,
    },
    decisions: {
      single: decided("single"),
      combined: decided("combined"),
      undone: decided("undone"),
      undecided: decided("undecided"),
    },
  }
}

/** A Wilson score interval: what the true rate may be, given so few tries. */
export const successRange = (
  passed: number,
  total: number,
): { readonly low: number; readonly high: number } => {
  if (total === 0) return { low: 0, high: 1 }
  const z = 1.96
  const rate = passed / total
  const base = 1 + (z * z) / total
  const middle = rate + (z * z) / (2 * total)
  const spread = z * Math.sqrt((rate * (1 - rate)) / total + (z * z) / (4 * total * total))
  return {
    low: Math.max(0, (middle - spread) / base),
    high: Math.min(1, (middle + spread) / base),
  }
}
