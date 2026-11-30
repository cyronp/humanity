import {
  type Approval,
  ConfirmationId,
  ProjectId,
  type Session,
  SessionId,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { inboxGroups, isQuestion } from "@/features/inbox/inbox"

const session = (id: string, status: Session["status"] = "waiting_for_human"): Session => ({
  id: SessionId.make(id),
  projectId: ProjectId.make("p1"),
  provider: "claude-code",
  sdkSessionId: null,
  title: `Thread ${id}`,
  branch: "main",
  worktreePath: "/repo",
  inWorktree: false,
  model: null,
  effort: null,
  autonomy: "ask",
  status,
  origin: "humanity",
  createdAt: "2026-11-30T00:00:00.000Z",
  updatedAt: "2026-11-30T00:00:00.000Z",
})

const confirmation = (
  id: string,
  sessionId: string,
  createdAt: string,
  toolName = "Bash",
): Approval => ({
  _tag: "confirmation",
  confirmation: {
    id: ConfirmationId.make(id),
    sessionId: SessionId.make(sessionId),
    toolUseId: `tool-${id}`,
    toolName,
    input: { command: "ls" },
    status: "pending",
    createdAt,
  },
})

describe("inboxGroups", () => {
  it("groups pending requests by thread, the thread waiting longest first", () => {
    const groups = inboxGroups(
      [
        confirmation("c1", "s1", "2026-11-30T10:05:00.000Z"),
        confirmation("c2", "s2", "2026-11-30T10:01:00.000Z"),
        confirmation("c3", "s1", "2026-11-30T10:00:00.000Z"),
        confirmation("c4", "gone", "2026-11-30T09:00:00.000Z"),
        confirmation("c5", "s3", "2026-11-30T09:00:00.000Z"),
      ],
      [session("s1"), session("s2"), session("s3", "ended")],
    )
    expect(groups.map((group) => [group.session.id, group.approvals.length, group.since])).toEqual([
      ["s1", 2, "2026-11-30T10:00:00.000Z"],
      ["s2", 1, "2026-11-30T10:01:00.000Z"],
    ])
  })

  it("tells a question from a request to allow", () => {
    expect(isQuestion(confirmation("q", "s1", "2026-11-30T10:00:00.000Z", "AskUserQuestion"))).toBe(
      true,
    )
    expect(isQuestion(confirmation("c", "s1", "2026-11-30T10:00:00.000Z"))).toBe(false)
  })
})
