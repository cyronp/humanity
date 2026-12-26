import type { SessionEvent } from "@humanity/contracts"
import type { Scenario } from "../fixtures.ts"
import { baseHandlers } from "./base.ts"
import { common, range } from "./review.ts"

const PATH = "/projects/p-acme/sessions/s-range"
const FILES = common.diffs[range.id] ?? []
const TOTALS = [
  { files: 1, additions: 2, deletions: 1 },
  { files: 2, additions: 6, deletions: 4 },
]

const withTurnChanges = (event: SessionEvent): SessionEvent => {
  if (event._tag !== "Snapshot") return event
  const results = event.messages.filter((message) => message.content._tag === "result")
  return {
    ...event,
    turnChanges: TOTALS.flatMap((totals, index) => {
      const result = results[index]
      return result === undefined ? [] : [{ messageId: result.id, ...totals }]
    }),
  }
}

const scenario = (uncommitted: typeof FILES, storage: Scenario["storage"] = {}): Scenario => ({
  path: PATH,
  storage: {
    "humanity.shelf": JSON.stringify({ open: true, tool: "git" }),
    "humanity.git-view": "changes",
    ...storage,
  },
  handlers: baseHandlers({
    ...common,
    diffs: { [range.id]: uncommitted },
    branchFiles: FILES,
    turnFiles: FILES.slice(0, 2),
    views: { [range.id]: (common.views[range.id] ?? []).map(withTurnChanges) },
  }),
})

export const changesScopes = scenario(FILES.slice(0, 3))

export const changesCommitted = scenario([])

export const changesWide = scenario(FILES.slice(0, 3), {
  "humanity.shelf": JSON.stringify({ open: true, tool: "git", maximized: true }),
})
