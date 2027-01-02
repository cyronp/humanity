import type { AgentProvider } from "@humanity/contracts"
import { type Normalized, normalizeSdkMessage } from "./normalize.ts"
import { normalizeAcpEvent } from "./normalizeAcp.ts"
import { normalizeCodexEvent } from "./normalizeCodex.ts"

export interface ProviderTraits {
  readonly normalize: (raw: unknown) => Normalized
  readonly reportsCost: boolean
  readonly refusesPdfs: boolean
  readonly forksOwnThread: boolean
  readonly startsOwnTurns: boolean
}

export const PROVIDER_TRAITS: Readonly<Record<AgentProvider, ProviderTraits>> = {
  "claude-code": {
    normalize: normalizeSdkMessage,
    reportsCost: true,
    refusesPdfs: false,
    forksOwnThread: false,
    startsOwnTurns: true,
  },
  codex: {
    normalize: normalizeCodexEvent,
    reportsCost: false,
    refusesPdfs: true,
    forksOwnThread: true,
    startsOwnTurns: false,
  },
  kiro: {
    normalize: normalizeAcpEvent,
    reportsCost: false,
    refusesPdfs: true,
    forksOwnThread: false,
    startsOwnTurns: false,
  },
  antigravity: {
    normalize: normalizeAcpEvent,
    reportsCost: false,
    refusesPdfs: false,
    forksOwnThread: true,
    startsOwnTurns: false,
  },
  acp: {
    normalize: normalizeAcpEvent,
    reportsCost: false,
    refusesPdfs: true,
    forksOwnThread: false,
    startsOwnTurns: false,
  },
}
