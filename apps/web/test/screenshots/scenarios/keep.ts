import {
  type ArchitectureDecision,
  type ArchitectureDecisionDraft,
  type Bookmark,
  type BookmarkDraft,
  formatSuggested,
  type Memory,
  type MemoryChange,
  memoryConflicts,
  type MemoryDraft,
  ProjectId,
  SUGGEST_TOOL,
} from "@humanity/contracts"
import {
  assistantText,
  at,
  type Scenario,
  session,
  snapshot,
  toolTurn,
  turnResult,
  userText,
} from "../fixtures.ts"
import { type MockHandlers, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
import { memory } from "./evidence.ts"
import { switches } from "./insights.ts"
import { ACME, backgroundThreads, projects } from "./world.ts"

const PATH = "/projects/p-acme/sessions/s-keep"

const thread = session({
  id: "s-keep",
  projectId: ACME,
  title: "Cap the reports range",
  branch: "humanity/71aa-reports-range",
  inWorktree: true,
  worktreePath: "C:/Users/dev/.humanity/worktrees/p-acme/s-keep",
  updatedAt: at(0),
})

const source = (kind: "correction" | "agent" | "message", messageId: string | null) => ({
  kind,
  sessionId: thread.id,
  messageId,
  label: thread.title,
})

const asked = userText(thread.id, "Limit the reports page to 90 days, and add a test for it.", -21)
const read = toolTurn(
  thread.id,
  [
    { id: "ke-1", name: "Read", input: { file_path: "src/reports/range.ts" }, output: "…" },
    {
      id: "ke-2",
      name: "Bash",
      input: { command: "yarn test range", description: "Run the range test" },
      output: "3 passed",
    },
  ],
  -20,
)
const capped = assistantText(
  thread.id,
  "Reports now stop at 90 days. `clampRange` cuts anything longer, and a test covers the edge.",
  -18,
)
const firstEnd = turnResult(thread.id, -18)
const corrected = userText(
  thread.id,
  "Use npm, never yarn. And why is the limit in the client too?",
  -12,
)
const suggested = toolTurn(
  thread.id,
  [
    {
      id: "ke-3",
      name: SUGGEST_TOOL,
      input: {
        kind: "decision",
        statement: "The server owns the 90 day limit, the client only shows it",
        why: "Two copies of the limit drifted apart once already.",
      },
      output: formatSuggested("m-agent"),
    },
  ],
  -9,
)

const messages = [
  asked,
  ...read.messages,
  capped,
  firstEnd,
  corrected,
  assistantText(
    thread.id,
    "It was a second copy of the same number. I removed it: the client now reads the limit the server sends.",
    -10,
  ),
  ...suggested.messages,
  turnResult(thread.id, -8),
]

const SAVED: ReadonlyArray<Memory> = [
  memory("m-npm", "Use yarn"),
  memory("m-corrected", "Use npm, never yarn", {
    state: "suggested",
    source: source("correction", corrected.id),
  }),
  memory("m-agent", "The server owns the 90 day limit, the client only shows it", {
    state: "suggested",
    category: "decision",
    rationale: "Two copies of the limit drifted apart once already.",
    source: source("agent", null),
  }),
]

/** Entries that change as the cards are answered, so the whole way through can be tried. */
const store = (saved = SAVED): MockHandlers => {
  let memories = saved
  let decisions: ReadonlyArray<ArchitectureDecision> = []
  let bookmarks: ReadonlyArray<Bookmark> = [
    {
      id: "b-1",
      sessionId: thread.id,
      kind: "message",
      targetId: firstEnd.id,
      messageId: firstEnd.id,
      title: "Reports now stop at 90 days",
      note: "",
      projectId: ProjectId.make(ACME),
      threadTitle: thread.title,
      available: true,
      createdAt: at(-5),
    },
  ]
  let count = 0
  const nextId = () => `new-${(count += 1)}`
  const patch = (id: string, more: Partial<Memory>) => {
    memories = memories.map((each) => (each.id === id ? { ...each, ...more } : each))
  }
  return {
    "Memory.list": () => value({ memories, conflicts: memoryConflicts(memories) }),
    "Memory.save": (payload: { readonly memory: MemoryDraft; readonly supersedes?: string }) => {
      const id = nextId()
      const made = memory(id, payload.memory.statement, payload.memory)
      memories = [made, ...memories]
      if (payload.supersedes !== undefined) {
        patch(payload.supersedes, { state: "superseded", supersededBy: id })
      }
      return value(made)
    },
    "Memory.change": (payload: { readonly id: string; readonly change: MemoryChange }) => {
      const { id, change } = payload
      if (change._tag === "Edit") {
        const { category, statement, rationale, providers } = change
        patch(id, { category, statement, rationale, providers })
      }
      if (change._tag === "Pin") patch(id, { pinned: change.pinned })
      if (change._tag === "Approve") patch(id, { state: "approved", supersededBy: null })
      if (change._tag === "Disable") patch(id, { state: "disabled" })
      if (change._tag === "Supersede") patch(id, { state: "superseded", supersededBy: change.by })
      return value(memories.find((each) => each.id === id))
    },
    "Memory.remove": (payload: { readonly id: string }) => {
      memories = memories.filter((each) => each.id !== payload.id)
      return value(undefined)
    },
    "Memory.decisions": () => value(decisions),
    "Memory.saveDecision": (payload: { readonly decision: ArchitectureDecisionDraft }) => {
      const { id, decidedAt, memoryId, projectId, title, rationale, source } = payload.decision
      const made: ArchitectureDecision = {
        id: id ?? nextId(),
        projectId,
        title,
        rationale,
        source,
        decidedAt: decidedAt ?? at(0),
        memoryId: memoryId ?? null,
        supersededBy: null,
        updatedAt: at(0),
      }
      decisions = [made, ...decisions.filter((each) => each.id !== made.id)]
      return value(made)
    },
    "Memory.removeDecision": (payload: { readonly id: string }) => {
      decisions = decisions.filter((each) => each.id !== payload.id)
      return value(undefined)
    },
    "Library.bookmarks": () => value(bookmarks),
    "Library.saveBookmark": (payload: { readonly bookmark: BookmarkDraft }) => {
      const { bookmark } = payload
      const old = bookmarks.find((each) => each.targetId === bookmark.targetId)
      const made: Bookmark = {
        ...bookmark,
        id: old?.id ?? nextId(),
        projectId: thread.projectId,
        threadTitle: thread.title,
        available: true,
        createdAt: at(0),
      }
      bookmarks = [made, ...bookmarks.filter((each) => each !== old)]
      return value(made)
    },
    "Library.removeBookmark": (payload: { readonly id: string }) => {
      bookmarks = bookmarks.filter((each) => each.id !== payload.id)
      return value(undefined)
    },
  }
}

const inThread = (after?: () => void): Scenario => ({
  path: PATH,
  handlers: baseHandlers({
    projects,
    sessions: [thread, ...backgroundThreads],
    views: {
      "s-keep": [
        snapshot({
          session: thread,
          messages,
          toolCalls: [...read.toolCalls, ...suggested.toolCalls],
          contextUsed: 41_000,
        }),
      ],
    },
    extra: store(),
  }),
  ...(after === undefined ? {} : { after }),
})

const opened = (kind: "rule" | "decision" | "bookmark") =>
  inThread(
    () =>
      // Once the transcript has settled at its end, as it is when a human clicks.
      void import("@/features/keep/atoms").then((all) =>
        setTimeout(
          () =>
            all.openKeep(asked.id, {
              projectId: thread.projectId,
              text: "Limit the reports page to 90 days",
              kind,
              source: source("message", asked.id),
              bookmark: {
                sessionId: thread.id,
                kind: "message",
                targetId: asked.id,
                messageId: asked.id,
                title: "Limit the reports page to 90 days",
              },
            }),
          2_000,
        ),
      ),
  )

const offered = (): Scenario => ({
  path: PATH,
  handlers: baseHandlers({
    projects,
    sessions: [thread, ...backgroundThreads],
    views: {
      "s-keep": [
        snapshot({
          session: thread,
          messages: [asked, ...read.messages, capped, firstEnd, corrected],
          toolCalls: read.toolCalls,
          contextUsed: 41_000,
        }),
      ],
    },
    extra: { ...store([]), ...switches() },
  }),
})

export const keepScenarios: Readonly<Record<string, Scenario>> = {
  "keep-suggested": inThread(),
  "keep-rule": opened("rule"),
  "keep-decision": opened("decision"),
  "keep-bookmark": opened("bookmark"),
  /** A message that reads like a rule, with every optional tool as it starts. */
  "tool-offers": offered(),
  "tool-offers-home": { ...offered(), path: "/" },
}
