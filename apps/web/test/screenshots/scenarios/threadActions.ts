import type { Session, SessionEvent } from "@humanity/contracts"
import { ForkUnavailable } from "@humanity/contracts"
import {
  assistantText,
  at,
  message,
  project,
  type Scenario,
  session,
  snapshot,
  turnResult,
  userText,
} from "../fixtures.ts"
import { failure, value } from "../mockSocket.ts"
import { baseHandlers } from "./base.ts"

const ACME = "p-acme"
const TITLE = "Let the reports page pick its date range"

const thread = (id: string, more: Partial<Session> = {}): Session =>
  session({
    projectId: ACME,
    title: TITLE,
    branch: `humanity/${id}`,
    inWorktree: true,
    worktreePath: `C:/Users/dev/.humanity/worktrees/p-acme/${id}`,
    updatedAt: at(-1),
    ...(more as object),
    id,
  })

const conversation = (id: string) => [
  userText(id, "Let the reports page pick its date range. Keep it under 90 days.", -12),
  assistantText(id, "The reports page now has a range picker: 7, 30 or 90 days.", -10),
  turnResult(id, -10),
  userText(id, "Now add a “This quarter” choice.", -8),
  assistantText(id, "Added “This quarter” to the picker, with a test for New Year.", -6),
  turnResult(id, -6),
]

const talk = (
  each: Session,
  messages: ReturnType<typeof conversation>,
): ReadonlyArray<SessionEvent> => [snapshot({ session: each, messages, contextUsed: 52_000 })]

const scenario = (options: {
  readonly status?: Session["status"]
  readonly checkpoint?: boolean
  readonly files?: number
  readonly refused?: boolean
}): Scenario => {
  const source = thread("s-range", { status: options.status ?? "idle" })
  const forked = thread("s-fork", { title: `${TITLE} (fork)`, parentId: source.id })
  const files = options.files ?? 2
  const talkOf = conversation(source.id)
  return {
    path: `/projects/${ACME}/sessions/${source.id}`,
    handlers: baseHandlers({
      projects: [project({ id: ACME })],
      sessions: [
        source,
        forked,
        session({ id: "s-other", projectId: ACME, title: "Fix the tooltip" }),
      ],
      views: {
        [source.id]: talk(source, talkOf),
        [forked.id]: talk(forked, [
          ...conversation(forked.id),
          message(
            forked.id,
            {
              _tag: "notice",
              level: "info",
              forkedFrom: source.id,
              text: `Forked from “${TITLE}”, in a worktree of its own with the files as they were then.`,
            },
            -2,
          ),
        ]),
      },
      extra: {
        "Sessions.rewindPreview": (payload: { readonly messageId: string }) =>
          value({
            messageId: payload.messageId,
            checkpoint: options.checkpoint ?? true,
            changes: Array.from({ length: files }, (_, index) => ({
              path: ["src/reports/range.ts", "src/reports/quarter.ts"][index] ?? `src/f${index}.ts`,
              since: (["modified", "added", "deleted"] as const)[index % 3],
            })),
            changed: files,
            removedMessages: 3,
            sharedCheckout: false,
            busyTerminals: 0,
          }),
        "Sessions.rewind": () => value(source),
        "Sessions.fork": () =>
          options.refused === true
            ? failure(new ForkUnavailable({ reason: "The files were not copied." }))
            : value(forked),
        "Sessions.delete": () => value(undefined),
      },
    }),
  }
}

export const threadActions = scenario({})
export const threadActionsWorking = scenario({ status: "running" })
export const threadActionsNoCheckpoint = scenario({ checkpoint: false, files: 0 })
export const threadActionsManyFiles = scenario({ files: 40 })
export const threadActionsRefused = scenario({ refused: true })
