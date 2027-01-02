import {
  addedAgentIn,
  type AgentProvider,
  type BuiltInProvider,
  isBuiltIn,
  type ReasoningEffort,
} from "@humanity/contracts"

export const DEFAULT_MODEL = "default"

export interface ReportedModel {
  readonly value: string
  readonly displayName: string
  readonly description: string
  readonly efforts?: ReadonlyArray<ReasoningEffort> | undefined
}

export interface PickerModel extends ReportedModel {
  readonly provider: AgentProvider
  readonly legacy: boolean
}

export interface ModelChoice {
  readonly provider: AgentProvider
  readonly model: string | null
  readonly accountId?: string | undefined
}

/** Whether the thread stays with the agent and account it has, and only its model changes. */
export const staysWithAgent = (
  thread: ModelChoice & { readonly accountId: string },
  choice: ModelChoice,
): boolean =>
  choice.provider === thread.provider &&
  (isBuiltIn(choice.provider)
    ? choice.accountId === undefined || choice.accountId === thread.accountId
    : addedAgentIn(choice.model) === addedAgentIn(thread.model))

const DEFAULT_ROW: Record<BuiltInProvider, ReportedModel> = {
  "claude-code": {
    value: DEFAULT_MODEL,
    displayName: "Default (recommended)",
    description: "The model Claude Code picks for your account",
  },
  codex: {
    value: DEFAULT_MODEL,
    displayName: "Default",
    description: "The model your Codex settings pick",
  },
  kiro: {
    value: DEFAULT_MODEL,
    displayName: "Default",
    description: "The model your Kiro settings pick",
  },
  antigravity: {
    value: DEFAULT_MODEL,
    displayName: "Default",
    description: "The model your Antigravity settings pick",
  },
}

export const pickerModels = (
  provider: AgentProvider,
  reported: ReadonlyArray<ReportedModel>,
): Array<PickerModel> => {
  const rows =
    !isBuiltIn(provider) || reported.some((model) => model.value === DEFAULT_MODEL)
      ? reported
      : [DEFAULT_ROW[provider], ...reported]
  return rows.map(({ value, displayName, description, efforts }) => ({
    provider,
    value,
    displayName,
    description,
    ...(efforts === undefined ? {} : { efforts }),
    legacy: provider === "claude-code" && value.startsWith("claude-"),
  }))
}

export const offeredProviders = (
  all: ReadonlyArray<AgentProvider>,
  current: AgentProvider,
  connected: Readonly<Record<AgentProvider, boolean>>,
  locked: boolean,
): Array<AgentProvider> =>
  all.filter((provider) => provider === current || (!locked && connected[provider]))

export const modelKey = (model: Pick<PickerModel, "provider" | "value">): string =>
  model.provider === "claude-code" ? model.value : `${model.provider}:${model.value}`

export const shortModelName = (model: ReportedModel): string =>
  model.displayName.replace(/\s*\(recommended\)$/i, "")

export const modelDisplayName = (
  models: ReadonlyArray<PickerModel>,
  value: string | null | undefined,
): string => {
  const wanted = value ?? DEFAULT_MODEL
  const found = models.find((model) => model.value === wanted)
  if (found !== undefined) return shortModelName(found)
  return wanted === DEFAULT_MODEL ? "Default" : wanted
}
