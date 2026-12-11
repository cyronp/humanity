import { useAtomValue } from "@effect/atom-react"
import {
  type ChatMessage,
  type LocalServer,
  mergeOffers,
  type OfferedUrl,
  type SessionId,
  type TerminalInfo,
  terminalLabel,
  type TerminalOwner,
  type ToolCall,
} from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useMemo, useState } from "react"
import { terminalsAtom } from "@/features/terminal/atoms"
import {
  bashOffers,
  type BrowserMemory,
  hasUnseen,
  markSeen,
  readMemory,
  storeMemory,
} from "./browser.ts"
import { useLocalServers } from "./ServerList.tsx"
import { agentTextOffers } from "@/features/chat/chatLinks"

export interface BrowserState {
  readonly sessionId: SessionId
  readonly offers: ReadonlyArray<OfferedUrl>
  readonly terminalNames: ReadonlyMap<string, string>
  readonly memory: BrowserMemory
  readonly unseen: boolean
  readonly change: (next: (memory: BrowserMemory) => BrowserMemory) => void
  readonly onSeen: () => void
  readonly working: boolean
  readonly lastResultId: string | undefined
}

const NO_TERMINALS: ReadonlyArray<TerminalInfo> = []

const threadServers = (
  servers: ReadonlyArray<LocalServer>,
  names: ReadonlyMap<string, string>,
): ReadonlyArray<OfferedUrl> =>
  servers
    .filter((server) => server.terminalId !== null && names.has(server.terminalId))
    .map((server) => ({ url: server.url, seenAt: "" }))

export const useBrowser = (
  sessionId: SessionId,
  toolCalls: Readonly<Record<string, ToolCall>>,
  messages: ReadonlyArray<ChatMessage>,
  working: boolean,
): BrowserState => {
  const owner: TerminalOwner = { _tag: "Session", sessionId }
  const result = useAtomValue(terminalsAtom(JSON.stringify(owner)))
  const terminals = AsyncResult.isSuccess(result) ? result.value : NO_TERMINALS
  const terminalNames = useMemo(
    () => new Map(terminals.map((terminal) => [terminal.id as string, terminalLabel(terminal)])),
    [terminals],
  )
  const bash = useMemo(() => bashOffers(Object.values(toolCalls)), [toolCalls])
  const said = useMemo(() => agentTextOffers(messages), [messages])
  const offers = useMemo(
    () =>
      mergeOffers(
        terminals.flatMap((terminal) => terminal.urls),
        bash,
        said,
      ),
    [terminals, bash, said],
  )
  const servers = useLocalServers(false)
  const watched = useMemo(
    () => [...offers, ...threadServers(servers, terminalNames)],
    [offers, servers, terminalNames],
  )

  const [state, setState] = useState(() => ({ sessionId, memory: readMemory(sessionId) }))
  const memory: BrowserMemory = state.sessionId === sessionId ? state.memory : readMemory(sessionId)

  const change = useCallback(
    (next: (memory: BrowserMemory) => BrowserMemory) =>
      setState((current) => {
        const from = current.sessionId === sessionId ? current.memory : readMemory(sessionId)
        const changed = next(from)
        if (changed === from && current.sessionId === sessionId) return current
        storeMemory(sessionId, changed)
        return { sessionId, memory: changed }
      }),
    [sessionId],
  )

  const onSeen = useCallback(
    () => change((current) => markSeen(current, watched)),
    [change, watched],
  )

  return {
    sessionId,
    offers,
    terminalNames,
    memory,
    unseen: hasUnseen(memory, watched),
    change,
    onSeen,
    working,
    lastResultId: messages.findLast((message) => message.content._tag === "result")?.id,
  }
}
