import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { useEffect, useEffectEvent } from "react"
import { registry } from "@/lib/registry"
import { chooseScope } from "./diffScope.ts"
import { requestGitView } from "./gitViewRequest.ts"

const STALE_AFTER_MS = 10_000

const askedAtom = Atom.family((_sessionId: string) =>
  Atom.make<number | undefined>(undefined).pipe(Atom.keepAlive),
)

export const requestCommit = (sessionId: string): void => {
  if (!requestGitView(sessionId, "changes")) return
  chooseScope(sessionId, "uncommitted")
  registry.set(askedAtom(sessionId), Date.now())
}

export const useCommitRequest = (sessionId: string, onAsked: () => void): void => {
  const asked = useAtomValue(askedAtom(sessionId))
  const answer = useEffectEvent(() => {
    if (asked === undefined) return
    registry.set(askedAtom(sessionId), undefined)
    if (Date.now() - asked < STALE_AFTER_MS) onAsked()
  })
  useEffect(() => {
    const frame = requestAnimationFrame(() => answer())
    return () => cancelAnimationFrame(frame)
  }, [asked])
}
