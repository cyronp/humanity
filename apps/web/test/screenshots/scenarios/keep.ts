import { type Bookmark, type BookmarkDraft, FileNotFound, ProjectId } from "@humanity/contracts"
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
import { failure, type MockHandlers, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"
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
  turnResult(thread.id, -8),
]

/** Entries that change as the cards are answered, so the whole way through can be tried. */
const store = (): MockHandlers => {
  const files = new Map([["AGENTS.md", "# acme-dashboard\n\nReports live in `src/reports`.\n"]])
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
  return {
    "Files.read": ({ path }: { readonly path: string }) => {
      const content = files.get(path)
      return content === undefined
        ? failure(new FileNotFound({ path }))
        : value({ _tag: "Text", path, content, version: `v${content.length}`, bom: false })
    },
    "Files.write": ({ path, content }: { readonly path: string; readonly content: string }) => {
      files.set(path, content)
      return value({ path, version: `v${content.length}` })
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
          toolCalls: read.toolCalls,
          contextUsed: 41_000,
        }),
      ],
    },
    extra: store(),
  }),
  ...(after === undefined ? {} : { after }),
})

const opened = (kind: "rule" | "bookmark") =>
  inThread(
    () =>
      // Once the transcript has settled at its end, as it is when a human clicks.
      void import("@/features/keep/atoms").then((all) =>
        setTimeout(
          () =>
            all.openKeep(asked.id, {
              text: "Limit the reports page to 90 days",
              kind,
              rule: thread,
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

export const keepScenarios: Readonly<Record<string, Scenario>> = {
  "keep-thread": inThread(),
  "keep-rule": opened("rule"),
  "keep-bookmark": opened("bookmark"),
}
