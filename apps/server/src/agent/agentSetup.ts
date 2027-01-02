import {
  ADDED_PROVIDER,
  type AgentProvider,
  type AgentSetup,
  CLAUDE_FOLDERS,
  launchFlags,
  NO_AGENT_SETUP,
  type ProviderModel,
  splitWords,
} from "@humanity/contracts"

/** One of Humanity's own by its name, an added one by its id too. */
export const setupKey = (provider: AgentProvider, agentId: string | null | undefined): string =>
  provider === ADDED_PROVIDER ? `${ADDED_PROVIDER}:${agentId ?? ""}` : provider

let setups: Readonly<Record<string, AgentSetup>> = {}

// Read as an agent starts, like the paths of the CLIs, so a change needs no restart.
export const applyAgentSetups = (next: Readonly<Record<string, AgentSetup>>): void => {
  setups = next
}

export const setupOf = (provider: AgentProvider, agentId?: string): AgentSetup =>
  setups[setupKey(provider, agentId)] ?? NO_AGENT_SETUP

export const setupVariables = (provider: AgentProvider, agentId?: string): Record<string, string> =>
  Object.fromEntries(setupOf(provider, agentId).variables.map(({ name, value }) => [name, value]))

export const setupArgs = (provider: AgentProvider, agentId?: string): ReadonlyArray<string> =>
  splitWords(setupOf(provider, agentId).options)

/** Claude Code's options as the Agent SDK takes them. */
export const claudeLaunchOptions = (): {
  readonly extraArgs: Record<string, string | null>
  readonly additionalDirectories: Array<string>
} => {
  const flags = launchFlags(setupOf("claude-code").options)
  return {
    extraArgs: Object.fromEntries(
      flags
        .filter(({ name }) => name !== CLAUDE_FOLDERS)
        .map(({ name, values }) => [name, values[0] ?? null]),
    ),
    additionalDirectories: flags
      .filter(({ name }) => name === CLAUDE_FOLDERS)
      .flatMap(({ values }) => values),
  }
}

/** Never the thread's own model: Claude Code does not start with the same one twice. */
export const claudeBackupModel = (model: string | undefined): string | undefined => {
  const backup = setupOf("claude-code").backupModel
  return backup === null || backup === model ? undefined : backup
}

/** What the agent offers, with the models the human added to it. */
export const withExtraModels = (
  models: ReadonlyArray<ProviderModel>,
  provider: AgentProvider,
): ReadonlyArray<ProviderModel> => [
  ...models,
  ...setupOf(provider)
    .models.filter((extra) => !models.some((model) => model.value === extra.value))
    .map((extra) => ({
      value: extra.value,
      displayName: extra.name.trim() || extra.value,
      description: "Added by you",
    })),
]
