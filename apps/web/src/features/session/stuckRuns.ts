import { useAtom, useAtomValue } from "@effect/atom-react"
import type { ThreadTelemetry } from "@humanity/contracts"
import { Atom } from "effect/reactivity"
import { useMemo } from "react"
import { useTool } from "@/features/workflow/useWorkflow"

const dismissedAtom = Atom.make<ReadonlySet<string>>(new Set<string>()).pipe(Atom.keepAlive)

const runKey = (sessionId: string, key: string) => `${sessionId}\n${key}`

export const useDismissedStuck = (sessionId: string, key: string | undefined) => {
  const [dismissed, setDismissed] = useAtom(dismissedAtom)
  const own = key === undefined ? undefined : runKey(sessionId, key)
  return {
    dismissed: own !== undefined && dismissed.has(own),
    dismiss: () => {
      if (own !== undefined) setDismissed(new Set([...dismissed, own]))
    },
  }
}

export const useNoticedStuck = (
  telemetry: ThreadTelemetry | undefined,
): ThreadTelemetry | undefined => {
  const notices = useTool("stuck")
  const dismissed = useAtomValue(dismissedAtom)
  return useMemo(() => {
    if (telemetry?.stuck == null) return telemetry
    const seen = dismissed.has(runKey(telemetry.sessionId, telemetry.stuck.key))
    return notices && !seen ? telemetry : { ...telemetry, stuck: null }
  }, [telemetry, notices, dismissed])
}
