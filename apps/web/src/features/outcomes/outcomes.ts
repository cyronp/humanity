import {
  type Attempt,
  matchesOutcomeFilter,
  type ModelOutcome,
  type OutcomeFilter,
  PROVIDER_NAMES,
  successRange,
} from "@humanity/contracts"
import { type PickerModel, shortModelName } from "@/features/providers/models"

const percent = (share: number) => `${Math.round(share * 100)}%`

export const firstPass = (
  outcome: Pick<ModelOutcome, "passedFirst" | "evaluated">,
): { readonly rate: string; readonly detail: string } => {
  if (outcome.evaluated === 0) return { rate: "Unknown", detail: "none evaluated" }
  const { low, high } = successRange(outcome.passedFirst, outcome.evaluated)
  return {
    rate: percent(outcome.passedFirst / outcome.evaluated),
    detail: `${outcome.passedFirst} of ${outcome.evaluated}, likely ${percent(low)}–${percent(high)}`,
  }
}

export const costOf = (
  outcome: Pick<ModelOutcome, "costUsd" | "costCoverage" | "attempts">,
): { readonly cost: string; readonly detail: string | undefined } => {
  if (outcome.costUsd === null) return { cost: "Unknown", detail: undefined }
  return {
    cost: `$${outcome.costUsd.toFixed(2)}`,
    detail:
      outcome.costCoverage < outcome.attempts
        ? `${outcome.costCoverage} of ${outcome.attempts} priced`
        : undefined,
  }
}

export const outcomeName = (
  outcome: Pick<ModelOutcome, "provider" | "model" | "requested">,
  models: ReadonlyArray<PickerModel>,
): string => {
  const value = outcome.requested ?? outcome.model
  const known = models.find(
    (model) =>
      model.provider === outcome.provider &&
      (model.value === outcome.model || (value !== null && model.value === value)),
  )
  if (known !== undefined) return shortModelName(known)
  return outcome.model ?? outcome.requested ?? `${PROVIDER_NAMES[outcome.provider]} default`
}

export const OUTCOME_PERIODS = [
  { value: "all", label: "Any time", days: undefined },
  { value: "week", label: "7 days", days: 7 },
  { value: "month", label: "30 days", days: 30 },
  { value: "quarter", label: "90 days", days: 90 },
] as const
export type OutcomePeriod = (typeof OUTCOME_PERIODS)[number]["value"]

export const periodStart = (period: OutcomePeriod, now: Date): string | undefined => {
  const days = OUTCOME_PERIODS.find((each) => each.value === period)?.days
  return days === undefined ? undefined : new Date(now.getTime() - days * 86_400_000).toISOString()
}

export const attemptsShown = (
  attempts: ReadonlyArray<Attempt>,
  filter: OutcomeFilter,
): ReadonlyArray<Attempt> =>
  attempts
    .filter((attempt) => matchesOutcomeFilter(attempt, filter))
    .toSorted((a, b) => b.submittedAt.localeCompare(a.submittedAt))

const FIRST_LABELS: Readonly<Record<Attempt["first"], string>> = {
  passed: "Passed first",
  failed: "Failed first",
  incomplete: "Incomplete checks",
  pending: "Not evaluated",
}

const KIND_LABELS: Readonly<Record<Attempt["kind"], string | undefined>> = {
  single: undefined,
  mixed: "Several models",
  combined: "Combined result",
  forked: "Fork",
  imported: "Imported",
}

export const attemptNote = (attempt: Attempt): string =>
  [
    KIND_LABELS[attempt.kind],
    attempt.first === "failed" && attempt.verifiedAt !== null
      ? "Failed first, passed later"
      : FIRST_LABELS[attempt.first],
  ]
    .filter((part) => part !== undefined)
    .join(" · ")
