import type { AgentCommand, AgentProvider } from "@humanity/contracts"

export const COMPACT: AgentCommand = {
  name: "compact",
  description: "Sum up the conversation so far, to free context.",
  hint: "",
}

/** What an agent takes before it has said so itself. Codex never does: Humanity runs this one for it. */
export const KNOWN_COMMANDS: Readonly<Partial<Record<AgentProvider, ReadonlyArray<AgentCommand>>>> =
  { "claude-code": [COMPACT], codex: [COMPACT] }

// Of Claude Code's own, those that are work for the thread. The others change its settings, which
// Humanity has its own controls for, or only make sense in its terminal.
const CLAUDE_WORK = new Set([
  "compact",
  "context",
  "init",
  "code-review",
  "security-review",
  "simplify",
  "verify",
  "batch",
  "deep-research",
  "insights",
])

interface ClaudeCommand {
  readonly name: string
  readonly description?: string | undefined
  readonly argumentHint?: string | undefined
  readonly builtin?: boolean | undefined
}

export const claudeCommands = (
  commands: ReadonlyArray<ClaudeCommand>,
): ReadonlyArray<AgentCommand> =>
  commands
    .filter(({ name, builtin }) => !/\s/.test(name) && (builtin !== true || CLAUDE_WORK.has(name)))
    .map(({ name, description, argumentHint }) => ({
      name,
      description: description ?? "",
      hint: argumentHint ?? "",
    }))
