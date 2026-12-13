import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"

export interface PageShot {
  readonly url: string
  readonly image: string
}

export interface TurnPageShots {
  readonly before: PageShot
  readonly after: PageShot
}

const KEPT_TURNS = 20

const shotsAtom = Atom.family((_resultId: string) =>
  Atom.make<TurnPageShots | undefined>(undefined).pipe(Atom.keepAlive),
)

const pending = new Map<string, PageShot>()
const kept: Array<string> = []

const release = (shot: PageShot | undefined) => {
  if (shot !== undefined) URL.revokeObjectURL(shot.image)
}

export const shotOf = (png: Uint8Array, url: string): PageShot => ({
  url,
  image: URL.createObjectURL(new Blob([png.slice()], { type: "image/png" })),
})

export const keepTurnStart = (sessionId: string, shot: PageShot) => {
  release(pending.get(sessionId))
  pending.set(sessionId, shot)
}

export const hasTurnStart = (sessionId: string): boolean => pending.has(sessionId)

export const dropTurnStart = (sessionId: string) => {
  release(pending.get(sessionId))
  pending.delete(sessionId)
}

export const keepTurnEnd = (sessionId: string, resultId: string, after: PageShot) => {
  const before = pending.get(sessionId)
  pending.delete(sessionId)
  if (before === undefined || registry.get(shotsAtom(resultId)) !== undefined) {
    release(before)
    release(after)
    return
  }
  registry.set(shotsAtom(resultId), { before, after })
  kept.push(resultId)
  while (kept.length > KEPT_TURNS) {
    const oldest = kept.shift()
    if (oldest === undefined) break
    const shots = registry.get(shotsAtom(oldest))
    release(shots?.before)
    release(shots?.after)
    registry.set(shotsAtom(oldest), undefined)
  }
}

export const useTurnPageShots = (resultId: string | undefined): TurnPageShots | undefined =>
  useAtomValue(shotsAtom(resultId ?? ""))
