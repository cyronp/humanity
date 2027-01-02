import { Schema } from "effect"
import { BuiltInProvider } from "./Provider.ts"

export const CLI_MINIMUM_VERSIONS: Readonly<Record<BuiltInProvider, string | null>> = {
  "claude-code": "2.1.358",
  codex: "0.169.0",
  kiro: "3.0.0",
  antigravity: "1.6.0",
}

export const CLI_COMMANDS: Readonly<Record<BuiltInProvider, string>> = {
  "claude-code": "claude",
  codex: "codex",
  kiro: "kiro-cli",
  antigravity: "agy",
}

export const CLI_RESUME_ARGS: Readonly<
  Partial<Record<BuiltInProvider, (sessionId: string) => ReadonlyArray<string>>>
> = {
  "claude-code": (sessionId) => ["--resume", sessionId],
  codex: (sessionId) => ["resume", sessionId],
  antigravity: (sessionId) => ["--conversation", sessionId],
}

export const CLI_CONFIG_VARIABLES: Readonly<Partial<Record<BuiltInProvider, string>>> = {
  "claude-code": "CLAUDE_CONFIG_DIR",
  codex: "CODEX_HOME",
  antigravity: "GEMINI_HOME",
}

export const CLI_LIVE_PROVIDERS: ReadonlyArray<BuiltInProvider> = ["claude-code", "codex"]

export const CLI_INSTALL_URLS: Readonly<Record<BuiltInProvider, string>> = {
  "claude-code": "https://code.claude.com/docs/en/setup",
  codex: "https://github.com/openai/codex#installing-and-running-codex-cli",
  kiro: "https://kiro.dev/docs/cli/",
  antigravity: "https://antigravity.google/docs/getting-started?tab=cli",
}

export const AgentCli = Schema.Struct({
  provider: BuiltInProvider,
  path: Schema.NullOr(Schema.String),
  version: Schema.NullOr(Schema.String),
  minimumVersion: Schema.NullOr(Schema.String),
  outdated: Schema.Boolean,
  updateCommand: Schema.String,
  installUrl: Schema.String,
})
export type AgentCli = typeof AgentCli.Type

export const AgentCliUpdate = Schema.Struct({
  output: Schema.String,
  cli: AgentCli,
})
export type AgentCliUpdate = typeof AgentCliUpdate.Type
