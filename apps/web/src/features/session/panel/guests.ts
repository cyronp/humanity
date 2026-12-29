import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { useMemo } from "react"
import { useTool } from "@/features/workflow/useWorkflow"
import { registry } from "@/lib/registry"
import { threadSignal } from "@/lib/threadSignal"
import { GUEST_TOOLS, type GuestTool } from "./shelf.ts"

interface Asked {
  readonly request: unknown
  /** Which time it was asked for, so asking again starts over. */
  readonly at: number
}

type Guests = Partial<Readonly<Record<GuestTool, Asked>>>

const NO_GUESTS: Guests = {}

const guestsAtom = Atom.make<ReadonlyMap<string, Guests>>(new Map()).pipe(Atom.keepAlive)

const change = (sessionId: string, next: (guests: Guests) => Guests) =>
  registry.set(
    guestsAtom,
    new Map(registry.get(guestsAtom)).set(
      sessionId,
      next(registry.get(guestsAtom).get(sessionId) ?? NO_GUESTS),
    ),
  )

export interface Arrival {
  readonly tool: GuestTool
  /** Keeps what the shelf shows, and opens next to it. */
  readonly beside: boolean
}

const waiting = new Map<string, Arrival>()
const arrivals = threadSignal<Arrival>()

/** Hears about tools opened in a thread, also one asked for before the thread was on screen. */
export const onGuestArrival = (sessionId: string, listener: (arrival: Arrival) => void) => {
  const early = waiting.get(sessionId)
  waiting.delete(sessionId)
  if (early !== undefined) listener(early)
  return arrivals.listen(sessionId, listener)
}

let count = 0

/** A tool that joins a thread's shelf when something opens it, and stays until it is closed. */
export const guestPanel = <Request extends { readonly sessionId: string }>(tool: GuestTool) => ({
  show: (request: Request, { beside = false }: { readonly beside?: boolean } = {}): void => {
    const at = (count += 1)
    change(request.sessionId, (guests) => ({ ...guests, [tool]: { request, at } }))
    const arrival = { tool, beside }
    if (!arrivals.send(request.sessionId, arrival)) waiting.set(request.sessionId, arrival)
  },
  /**
   * Changes what it was opened with, for the next time it is read. It does not start over.
   * With `asked`, only if it was not opened again since.
   */
  update: (request: Request, asked?: number): void =>
    change(request.sessionId, (guests) => {
      const known = guests[tool]
      return known === undefined || (asked !== undefined && asked !== known.at)
        ? guests
        : { ...guests, [tool]: { ...known, request } }
    }),
  use: (sessionId: string): { readonly request: Request | undefined; readonly at: number } => {
    const known = useAtomValue(guestsAtom).get(sessionId)?.[tool]
    return { request: known?.request as Request | undefined, at: known?.at ?? 0 }
  },
})

export const dismissGuest = (sessionId: string, tool: GuestTool): void =>
  change(sessionId, ({ [tool]: _gone, ...rest }) => rest)

/** The tools opened in a thread and not closed since. */
export const useOpenGuests = (sessionId: string): ReadonlyArray<GuestTool> => {
  const guests = useAtomValue(guestsAtom).get(sessionId) ?? NO_GUESTS
  return useMemo(() => GUEST_TOOLS.filter((tool) => guests[tool] !== undefined), [guests])
}

/** The ones that can be opened at all, with the optional tools that are on. */
export const useGuestTools = (): ReadonlyArray<GuestTool> => {
  const replay = useTool("replay")
  const visual = useTool("visualChecks")
  return useMemo(
    () => GUEST_TOOLS.filter((tool) => (tool === "replay" ? replay : tool !== "visual" || visual)),
    [replay, visual],
  )
}
