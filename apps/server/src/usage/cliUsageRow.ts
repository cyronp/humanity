import type { AgentProvider } from "@humanity/contracts"

export interface CliUsageRow {
  readonly id: string
  readonly provider: AgentProvider
  readonly conversationId: string
  readonly folder: string | null
  readonly model: string | null
  readonly inputTokens: number
  readonly outputTokens: number
  readonly cacheReadTokens: number
  readonly cacheCreationTokens: number
  readonly turns: number
  readonly endedAt: string
}

export const isoTime = (value: string | number): string | undefined => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}
