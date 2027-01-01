import { useAtomValue } from "@effect/atom-react"
import type { WorkflowTool } from "@humanity/contracts"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"
import { readStoredJson, writeStoredJson } from "@/lib/storage"

const KEY = "humanity.toolOffers.declined"

const stored = (): ReadonlySet<string> => {
  const read = readStoredJson(KEY)
  return new Set(Array.isArray(read) ? read.filter((each) => typeof each === "string") : [])
}

const declinedAtom = Atom.make<ReadonlySet<string>>(stored()).pipe(Atom.keepAlive)

/** Never offers this tool again: the human said no, or turned it off. */
export const declineOffer = (tool: WorkflowTool): void => {
  const next = new Set([...registry.get(declinedAtom), tool])
  registry.set(declinedAtom, next)
  writeStoredJson(KEY, [...next])
}

export const useDeclined = (tool: WorkflowTool): boolean => useAtomValue(declinedAtom).has(tool)
