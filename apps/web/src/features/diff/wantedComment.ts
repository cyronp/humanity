import type { AgentComment } from "@humanity/contracts"
import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"

export type WantedComment = "first" | Pick<AgentComment, "path" | "body">

const wantedAtom = Atom.family((_sessionId: string) =>
  Atom.make<WantedComment | undefined>(undefined).pipe(Atom.keepAlive),
)

export const wantComment = (sessionId: string, wanted: WantedComment | undefined): void =>
  registry.set(wantedAtom(sessionId), wanted)

export const useWantedComment = (sessionId: string): WantedComment | undefined =>
  useAtomValue(wantedAtom(sessionId))
