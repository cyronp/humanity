import type { AgentProvider } from "@humanity/contracts"

export const AGENTS_FILE = "AGENTS.md"
export const CLAUDE_FILE = "CLAUDE.md"

/** The instruction files at the root of a project. Null for one that isn't there. */
export interface RuleFiles {
  readonly agents: string | null
  readonly claude: string | null
}

const IMPORTS_AGENTS = /^\s*@(?:\.\/)?AGENTS\.md\s*$/m

/** Where a rule goes: each file there is, or a new one for the agent in this thread. */
export const ruleTargets = (
  { agents, claude }: RuleFiles,
  provider: AgentProvider,
): ReadonlyArray<string> => {
  if (agents === null && claude === null) {
    return [provider === "claude-code" ? CLAUDE_FILE : AGENTS_FILE]
  }
  const reachesClaude = agents !== null && claude !== null && IMPORTS_AGENTS.test(claude)
  return [
    ...(agents === null ? [] : [AGENTS_FILE]),
    ...(claude === null || reachesClaude ? [] : [CLAUDE_FILE]),
  ]
}

const HEADING = "## Rules to keep"

const headingLevel = (line: string) => /^(#{1,6})\s/.exec(line)?.[1]?.length

/** The file with the rule as the last item of its own section, or as it was if it has the rule. */
export const withRule = (content: string, rule: string): string => {
  const eol = content.includes("\r\n") ? "\r\n" : "\n"
  const item = `- ${rule.replace(/\s+/g, " ").trim()}`
  const lines = content.split(/\r?\n/)
  if (lines.some((line) => line.trim() === item)) return content
  const heading = lines.findIndex((line) => line.trim() === HEADING)
  if (heading < 0) {
    const before = content.trimEnd()
    return `${before === "" ? "" : `${before}${eol}${eol}`}${HEADING}${eol}${eol}${item}${eol}`
  }
  const next = lines.findIndex((line, index) => index > heading && (headingLevel(line) ?? 7) <= 2)
  let end = next < 0 ? lines.length : next
  while (end > heading + 1 && lines[end - 1]?.trim() === "") end -= 1
  const made = end === heading + 1 ? ["", item] : [item]
  return [...lines.slice(0, end), ...made, ...lines.slice(end)].join(eol)
}
