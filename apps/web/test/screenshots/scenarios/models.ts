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
}

const status = (provider: AgentProvider): ProviderStatus => ({
  connection: {
    _tag: "Connected",
    method: "plan",
    label: "Plan",
    email: "dev@acme.test",
    organization: null,
    subscriptionShadowed: false,
  },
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
}
