import type { ReasoningEffort } from "@humanity/contracts"

export const DEFAULT_EFFORT = "default"

export interface EffortOption {
  readonly value: ReasoningEffort | typeof DEFAULT_EFFORT
  readonly label: string
  readonly description?: string
}

export const EFFORT_OPTIONS: ReadonlyArray<EffortOption> = [
  {
    value: DEFAULT_EFFORT,
    label: "Default",
    description: "The effort the model picks on its own.",
  },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "Extra high" },
  {
    value: "max",
    label: "Max",
    description: "As much as the model allows. Runs as High where Max is not supported.",
  },
]

const EFFORT_FILLS: Readonly<Record<EffortOption["value"], string>> = {
  default: "bg-effort-low",
  low: "bg-effort-low",
  medium: "bg-effort-medium",
  high: "bg-effort-high",
  xhigh: "bg-effort-xhigh",
  max: "bg-effort-max deep-glow",
}

export const effortFill = (effort: EffortOption["value"]): string => EFFORT_FILLS[effort]

export const effortLabel = (effort: ReasoningEffort | null): string =>
  EFFORT_OPTIONS.find((option) => option.value === (effort ?? DEFAULT_EFFORT))?.label ??
  effort ??
  "Default"

export const effortOptionsFor = (
  efforts: ReadonlyArray<ReasoningEffort> | undefined,
): ReadonlyArray<EffortOption> =>
  efforts === undefined
    ? EFFORT_OPTIONS
    : EFFORT_OPTIONS.filter(
        (option) => option.value === DEFAULT_EFFORT || efforts.includes(option.value),
      )

export const effortStop = (
  options: ReadonlyArray<EffortOption>,
  effort: ReasoningEffort | null,
): number => {
  const rank = (value: EffortOption["value"]) =>
    EFFORT_OPTIONS.findIndex((option) => option.value === value)
  const wanted = rank(effort ?? DEFAULT_EFFORT)
  return Math.max(
    0,
    options.findLastIndex((option) => rank(option.value) <= wanted),
  )
}
