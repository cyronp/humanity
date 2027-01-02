import type { AgentProvider, ProviderStatus, ReasoningEffort } from "@humanity/contracts"
import { at } from "../fixtures.ts"
import { type MockHandlers, value } from "../mockSocket.ts"

const EVERY: ReadonlyArray<ReasoningEffort> = ["low", "medium", "high", "xhigh", "max"]

const model = (
  id: string,
  displayName: string,
  description: string,
  efforts: ReadonlyArray<ReasoningEffort> = EVERY,
) => ({ value: id, displayName, description, efforts })

const MODELS: Readonly<Record<AgentProvider, ProviderStatus["models"]>> = {
  "claude-code": [
    model("default", "Default (recommended)", "Opus 5.5 for this plan"),
    model("opus", "Opus 5.5", "Most capable for complex work"),
    model("sonnet", "Sonnet 5.5", "Fast and capable for everyday tasks", ["low", "medium", "high"]),
    model("haiku", "Haiku 5.5", "Fastest for quick answers", []),
    model("claude-opus-5", "Opus 5", "The Opus before this one"),
    model("claude-sonnet-5", "Sonnet 5", "The Sonnet before this one"),
  ],
  codex: [
    model("gpt-astra", "GPT Astra", "For long tasks with several stages"),
    model("gpt-sol", "GPT Sol", "Balanced for everyday coding", ["low", "medium", "high", "xhigh"]),
    model("gpt-terra", "GPT Terra", "Quick edits and questions", ["low", "medium", "high"]),
    model("gpt-luna", "GPT Luna", "Small and cheap", ["low", "medium"]),
  ],
  kiro: [
    model("auto", "Auto", "Picks a model for each task"),
    model("claude-opus-5.5", "Claude Opus 5.5", "Most capable"),
    model("claude-sonnet-5.5", "Claude Sonnet 5.5", "Balanced"),
    model("claude-haiku-5.5", "Claude Haiku 5.5", "Fastest"),
    model("deepseek", "DeepSeek", "Open weights"),
    model("minimax", "MiniMax", "Open weights"),
    model("qwen-coder", "Qwen Coder", "Open weights, for code"),
  ],
  antigravity: [
    model("gemini-neon", "Gemini Neon", "Thinking: low, high", ["low", "high"]),
    model("gemini-flash", "Gemini Flash", "Thinking: low, medium, high", ["low", "medium", "high"]),
    model("claude-sonnet", "Claude Sonnet 5.5", "Thinking", []),
    model("gpt-oss", "GPT-OSS 120B", "Medium", []),
  ],
  acp: [
    model("goose", "Goose", "Its own default model"),
    model("goose/gpt-sol", "Goose · GPT Sol", "Balanced"),
    model("opencode", "OpenCode", "Its own default model"),
  ],
}

const CONNECTED = {
  _tag: "Connected",
  method: "plan",
  label: "Plan",
  email: "dev@acme.test",
  organization: null,
  subscriptionShadowed: false,
} as const

const listed = (
  id: string,
  name: string,
  version: string,
  description: string,
  problem: string | null = null,
) => ({ id, name, version, description, website: null, problem })

const status = (provider: AgentProvider): ProviderStatus => ({
  connection: CONNECTED,
  models: MODELS[provider],
  cliVersion: "3.4.0",
  home: null,
  executable: `C:/Users/dev/.local/bin/${provider}.exe`,
  checkedAt: at(-1),
})

const account = (provider: AgentProvider, id: string, name: string) => ({
  id,
  name,
  isDefault: id === "default",
  linkedFolder: false,
  active: id === "default",
  status: status(provider),
})

export const everyProvider: MockHandlers = {
  "Providers.status": (payload: { readonly provider: AgentProvider }) =>
    value(status(payload.provider)),
  "Providers.accounts": (payload: { readonly provider: AgentProvider }) =>
    value(
      payload.provider === "codex"
        ? [account("codex", "default", "Default login"), account("codex", "work", "Work")]
        : [account(payload.provider, "default", "Default login")],
    ),
  "AgentSetups.get": ({ provider }: { readonly provider: AgentProvider }) =>
    value(
      provider === "claude-code"
        ? {
            variables: [
              { name: "ANTHROPIC_BASE_URL", value: "https://openrouter.ai/api" },
              { name: "ANTHROPIC_AUTH_TOKEN", value: "not-a-real-key" },
            ],
            options: "",
            models: [{ value: "moonshotai/kimi-k3", name: "Kimi K3" }],
            backupModel: "sonnet",
          }
        : { variables: [], options: "", models: [], backupModel: null },
    ),
  "AddedAgents.list": () =>
    value([
      {
        id: "goose",
        name: "Goose",
        command: "goose acp",
        version: "1.14.0",
        newer: null,
        connection: CONNECTED,
        signIns: [],
      },
      {
        id: "opencode",
        name: "OpenCode",
        command: "npx opencode-ai@1.0.20 acp",
        version: "1.0.20",
        newer: "1.1.2",
        connection: { _tag: "SignedOut" },
        signIns: [{ id: "login", name: "Sign in", description: "" }],
      },
    ]),
  "AddedAgents.listed": () =>
    value([
      listed("amp-acp", "Amp", "0.0.1754", "Sourcegraph's coding agent"),
      listed("auggie", "Auggie CLI", "0.9.1", "Augment Code's coding agent"),
      listed("cline", "Cline", "2.4.0", "Autonomous coding agent"),
      listed("cursor", "Cursor", "2026.1.1", "Cursor's agent for the terminal"),
      listed("deepagents", "DeepAgents", "0.3.0", "LangChain's agent harness"),
      listed("devin", "Devin", "1.0.0", "Cognition's coding agent"),
      listed("factory-droid", "Factory Droid", "0.41.0", "Factory's coding agent"),
      listed("gemini", "Gemini CLI", "0.21.0", "Google's agent for the terminal"),
      listed("github-copilot-cli", "GitHub Copilot", "0.0.400", "GitHub's coding agent"),
      listed("gitlab-duo", "GitLab Duo", "8.50.0", "GitLab's coding agent"),
      listed("glm-acp-agent", "GLM Agent", "1.0.0", "Z.ai's coding agent"),
      listed("grok-build", "Grok Build", "0.2.0", "xAI's coding agent"),
      listed("junie", "Junie", "1.2.0", "JetBrains' coding agent"),
      listed("kilo", "Kilo", "7.0.0", "Open-source coding agent"),
      listed("kimi-code", "Kimi Code", "1.1.0", "Moonshot's coding agent"),
      listed("minimax-code", "MiniMax Code", "0.4.0", "MiniMax's coding agent"),
      listed("mistral-vibe", "Mistral Vibe", "1.3.3", "Mistral's coding agent"),
      listed("qoder", "Qoder CLI", "0.1.20", "AI coding assistant"),
      listed("qwen-code", "Qwen Code", "0.5.0", "Alibaba's coding agent"),
      listed("vtcode", "VT Code", "0.50.0", "Coding agent in Rust"),
    ]),
}
