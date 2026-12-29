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

const RULE =
  /(?:^|[.!?\n,]\s*|\b(?:and|please|also)\s+)(?:always|never|from now on|remember (?:to|that)|don't ever|do not ever|make sure (?:to |you )?always)\b/i

const LONGEST_RULE = 600

/** Whether a message tells the agent how to work from now on, not only what to do next. */
export const soundsLikeRule = (text: string): boolean =>
  text.length <= LONGEST_RULE && RULE.test(text)
