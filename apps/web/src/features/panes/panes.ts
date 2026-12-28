export interface ThreadSearch {
  readonly file?: string | undefined
  readonly message?: string | undefined
  readonly beside?: string | undefined
  readonly side?: "left" | undefined
  readonly besideMessage?: string | undefined
}

export const SPLIT_MIN_WINDOW = 800

const TEXTS = ["file", "message", "beside", "besideMessage"] as const

export const parseThreadSearch = (search: Readonly<Record<string, unknown>>): ThreadSearch => ({
  ...Object.fromEntries(
    TEXTS.flatMap((key) => (typeof search[key] === "string" ? [[key, search[key]]] : [])),
  ),
  ...(search["side"] === "left" ? { side: "left" } : {}),
})

const ALONE = { beside: undefined, side: undefined, besideMessage: undefined } as const

export const keepingBeside = (current: ThreadSearch, next: ThreadSearch): ThreadSearch =>
  "beside" in next || current.beside === undefined
    ? next
    : {
        ...next,
        beside: current.beside,
        side: current.side,
        besideMessage: current.besideMessage,
      }

export const threadsOf = (
  focused: string,
  { beside, side }: ThreadSearch,
  before: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  if (beside === undefined) return [focused]
  if (beside === focused) return before.length > 1 && before.includes(focused) ? before : [focused]
  return side === "left" ? [beside, focused] : [focused, beside]
}

export const settledSearch = (
  focused: string,
  search: ThreadSearch,
  threads: ReadonlyArray<string>,
): ThreadSearch => {
  const beside = threads.find((thread) => thread !== focused)
  return {
    file: search.file,
    message: search.message ?? search.besideMessage,
    beside,
    side: beside !== undefined && threads[0] === beside ? "left" : undefined,
    besideMessage: undefined,
  }
}

export const swappedSearch = (focused: string, search: ThreadSearch): ThreadSearch => ({
  message: search.besideMessage,
  beside: focused,
  side: search.side === "left" ? undefined : "left",
  besideMessage: search.message,
})

export const openedBeside = (
  search: ThreadSearch,
  thread: string,
  message?: string,
): ThreadSearch => ({ ...search, beside: thread, besideMessage: message })

export const aloneSearch = (search: ThreadSearch): ThreadSearch => ({
  file: search.file,
  message: search.message,
  ...ALONE,
})

export const besideAloneSearch = (search: ThreadSearch): ThreadSearch => ({
  message: search.besideMessage,
  ...ALONE,
})

export interface Slot {
  readonly key: number
  readonly thread: string
}

export const nextSlots = (
  slots: ReadonlyArray<Slot>,
  threads: ReadonlyArray<string>,
): ReadonlyArray<Slot> => {
  if (slots.length === threads.length && slots.every(({ thread }, at) => thread === threads[at])) {
    return slots
  }
  const fresh = Math.max(0, ...slots.map(({ key }) => key)) + 1
  return threads.map((thread, at) => {
    const held = slots.find((slot) => slot.thread === thread)
    if (held !== undefined) return held
    const left = slots[at]
    const free = left !== undefined && !threads.includes(left.thread)
    return { key: free ? left.key : fresh + at, thread }
  })
}

export const shareOf = (stored: number | null): number =>
  stored === null || stored <= 0 || stored >= 1 ? 0.5 : stored
