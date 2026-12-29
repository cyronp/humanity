import {
  type CheckSuite,
  type DiscoveredCheck,
  isSuiteName,
  MAX_CHECK_SUITES,
  MAX_SUITE_NAME_LENGTH,
} from "@humanity/contracts"

export interface CheckDraft {
  readonly key: string
  readonly suggestion: DiscoveredCheck
  readonly selected: boolean
  readonly name: string
  readonly command: string
  readonly autoRun: boolean
  readonly alreadyConfigured: boolean
}

const normalizeCommand = (command: string): string => command.trim().replace(/\s+/g, " ")

export const isAlreadyConfigured = (
  suggestion: Pick<DiscoveredCheck, "name" | "command">,
  existing: ReadonlyArray<CheckSuite>,
): boolean => {
  const targetCommand = normalizeCommand(suggestion.command)
  return existing.some(
    (suite) => suite.name === suggestion.name || normalizeCommand(suite.command) === targetCommand,
  )
}

export const buildCheckDrafts = (
  suggestions: ReadonlyArray<DiscoveredCheck>,
  existing: ReadonlyArray<CheckSuite>,
): ReadonlyArray<CheckDraft> =>
  suggestions.map((suggestion) => {
    const configured = isAlreadyConfigured(suggestion, existing)
    return {
      key: `${suggestion.workingFolder}::${suggestion.scriptName}`,
      suggestion,
      selected: !configured && suggestion.selectedByDefault,
      name: suggestion.name,
      command: suggestion.command,
      autoRun: suggestion.recommendedAutoRun,
      alreadyConfigured: configured,
    }
  })

const uniqueName = (raw: string, used: Set<string>): string => {
  const base = raw.trim()
  if (isSuiteName(base) && !used.has(base)) {
    used.add(base)
    return base
  }
  const fallback = isSuiteName(base) ? base : "check"
  for (let n = 2; n < 100; n++) {
    const suffix = `-${n}`
    const candidate = `${fallback.slice(0, MAX_SUITE_NAME_LENGTH - suffix.length)}${suffix}`
    if (isSuiteName(candidate) && !used.has(candidate)) {
      used.add(candidate)
      return candidate
    }
  }
  return fallback
}

export const mergeSelectedChecks = (
  existing: ReadonlyArray<CheckSuite>,
  drafts: ReadonlyArray<CheckDraft>,
): {
  readonly merged: ReadonlyArray<CheckSuite>
  readonly added: number
  readonly error?: string | undefined
} => {
  const usedNames = new Set(existing.map((suite) => suite.name))
  const usedCommands = new Set(existing.map((suite) => normalizeCommand(suite.command)))
  const addedSuites: Array<CheckSuite> = []

  for (const draft of drafts) {
    if (!draft.selected || draft.alreadyConfigured) continue
    const command = draft.command.trim()
    if (command === "") {
      return { merged: existing, added: 0, error: `Enter a command for "${draft.name}".` }
    }
    const name = draft.name.trim()
    if (!isSuiteName(name)) {
      return {
        merged: existing,
        added: 0,
        error: `Suite name "${name}" must use letters, numbers, dots, dashes, colons or underscores (up to 40 chars).`,
      }
    }
    const normalized = normalizeCommand(command)
    if (usedCommands.has(normalized)) continue
    if (existing.length + addedSuites.length >= MAX_CHECK_SUITES) break
    const finalName = uniqueName(name, usedNames)
    usedCommands.add(normalized)
    addedSuites.push({ name: finalName, command, autoRun: draft.autoRun })
  }

  return {
    merged: [...existing, ...addedSuites],
    added: addedSuites.length,
  }
}
