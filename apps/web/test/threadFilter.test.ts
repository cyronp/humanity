import {
  type AgentProvider,
  DEFAULT_PROJECT_SETTINGS,
  type MessageHit,
  type Project,
  ProjectId,
  type Session,
  SessionId,
  type SessionStatus,
  type ThreadTelemetry,
} from "@humanity/contracts"
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  DEFAULT_THREAD_FILTER,
  firstHitPerThread,
  isDefaultFilter,
  readStoredFilter,
  selectHistory,
  selectThreads,
  storeFilter,
  type Thread,
  threadSections,
} from "@/features/sidebar/threadFilter"

const project = (id: string, name: string): Project => ({
  id: ProjectId.make(id),
  name,
  localPath: `/repos/${name}`,
  githubFullName: null,
  gitlab: null,
  defaultBranch: "main",
  defaultAutonomy: null,
  settings: DEFAULT_PROJECT_SETTINGS,
  createdAt: "2026-11-01T00:00:00.000Z",
})

const nothing = new Map<string, ThreadTelemetry>()

const web = project("p1", "web-app")
const api = project("p2", "billing-api")

const thread = (
  id: string,
  owner: Project,
  title: string,
  status: SessionStatus,
  updatedAt: string,
  provider: AgentProvider = "claude-code",
): Thread => {
  const session: Session = {
    id: SessionId.make(id),
    projectId: owner.id,
    provider,
    sdkSessionId: null,
    title,
    branch: `humanity/${id}-${title.toLowerCase().replaceAll(" ", "-")}`,
    worktreePath: `/home/me/.humanity/worktrees/${owner.id}/${id}`,
    inWorktree: true,
    origin: "humanity",
    model: null,
    effort: null,
    autonomy: "ask",
    status,
    createdAt: updatedAt,
    updatedAt,
  }
  return { session, project: owner }
}

const threads = [
  thread("a", web, "Fix login bug", "idle", "2026-11-10T10:00:00.000Z"),
  thread("b", api, "Add invoices", "waiting_for_human", "2026-11-10T12:00:00.000Z", "codex"),
  thread("c", web, "Dark mode", "ended", "2026-11-10T14:00:00.000Z"),
  thread("d", api, "Retry webhooks", "running", "2026-11-10T08:00:00.000Z"),
]

const ids = (selected: ReadonlyArray<Thread>) => selected.map((t) => t.session.id)

describe("selectThreads", () => {
  it("shows every thread that is not over, newest first, by default", () => {
    expect(ids(selectThreads(threads, "", DEFAULT_THREAD_FILTER))).toEqual(["b", "a", "d"])
  })

  it("searches titles, project names and branches, every word anywhere", () => {
    const search = (query: string) => ids(selectThreads(threads, query, DEFAULT_THREAD_FILTER))
    expect(search("LOGIN")).toEqual(["a"])
    expect(search("billing")).toEqual(["b", "d"])
    expect(search("humanity/d-")).toEqual(["d"])
    expect(search("web fix")).toEqual(["a"])
    expect(search("web invoices")).toEqual([])
    expect(search("   ")).toEqual(["b", "a", "d"])
  })

  it("filters by project and by state, and sorts oldest first on request", () => {
    expect(
      ids(selectThreads(threads, "", { ...DEFAULT_THREAD_FILTER, projectIds: [api.id] })),
    ).toEqual(["b", "d"])
    expect(
      ids(
        selectThreads(threads, "", {
          projectIds: [],
          providers: [],
          statuses: ["ended", "idle"],
          order: "oldest",
          groupBy: "none",
        }),
      ),
    ).toEqual(["a", "c"])
  })

  it("filters by provider, any of those chosen", () => {
    const only = (providers: ReadonlyArray<AgentProvider>) =>
      ids(selectThreads(threads, "", { ...DEFAULT_THREAD_FILTER, providers }))
    expect(only(["codex"])).toEqual(["b"])
    expect(only(["claude-code"])).toEqual(["a", "d"])
    expect(only(["codex", "claude-code"])).toEqual(["b", "a", "d"])
    expect(only(["kiro"])).toEqual([])
  })

  it("ignores a chosen project that no longer exists", () => {
    const filter = { ...DEFAULT_THREAD_FILTER, projectIds: ["gone"] }
    expect(ids(selectThreads(threads, "", filter))).toEqual(["b", "a", "d"])
  })
})

const hit = (sessionId: string, messageId: string): MessageHit => ({
  sessionId: SessionId.make(sessionId),
  projectId: ProjectId.make("p1"),
  messageId,
  kind: "agent",
  snippet: "a match",
  createdAt: "2026-11-10T10:00:00.000Z",
})

describe("message matches", () => {
  it("keeps each thread's best hit, the first the search answered", () => {
    const matches = firstHitPerThread([hit("a", "m1"), hit("c", "m2"), hit("a", "m3")])
    expect([...matches.keys()]).toEqual(["a", "c"])
    expect(matches.get("a")?.messageId).toBe("m1")
  })

  it("adds threads whose messages match to those whose names do, within the filter", () => {
    const matches = firstHitPerThread([hit("d", "m1"), hit("c", "m2")])
    expect(ids(selectThreads(threads, "login", DEFAULT_THREAD_FILTER, matches))).toEqual(["a", "d"])
    expect(ids(selectHistory(threads, "login", DEFAULT_THREAD_FILTER, matches))).toEqual(["c"])
  })
})

describe("selectHistory", () => {
  const history = [
    ...threads,
    thread("e", api, "Old migration", "ended", "2026-11-09T09:00:00.000Z"),
    thread("f", web, "Login page copy", "ended", "2026-11-10T16:00:00.000Z"),
  ]

  it("lists only the threads that are over, newest first whatever the sidebar's order", () => {
    const filter = { ...DEFAULT_THREAD_FILTER, order: "oldest" as const }
    expect(ids(selectHistory(history, "", filter))).toEqual(["f", "c", "e"])
  })

  it("follows the sidebar's search and project filter", () => {
    expect(ids(selectHistory(history, "login", DEFAULT_THREAD_FILTER))).toEqual(["f"])
    expect(
      ids(selectHistory(history, "", { ...DEFAULT_THREAD_FILTER, projectIds: [api.id] })),
    ).toEqual(["e"])
  })

  it("follows the sidebar's provider filter", () => {
    const withCodex = [
      ...history,
      thread("g", web, "Codex spike", "ended", "2026-11-10T18:00:00.000Z", "codex"),
    ]
    expect(
      ids(selectHistory(withCodex, "", { ...DEFAULT_THREAD_FILTER, providers: ["codex"] })),
    ).toEqual(["g"])
  })
})

describe("isDefaultFilter", () => {
  it("does not care about the order states were ticked in", () => {
    expect(isDefaultFilter(DEFAULT_THREAD_FILTER)).toBe(true)
    expect(
      isDefaultFilter({
        ...DEFAULT_THREAD_FILTER,
        statuses: [...DEFAULT_THREAD_FILTER.statuses].reverse(),
      }),
    ).toBe(true)
    expect(isDefaultFilter({ ...DEFAULT_THREAD_FILTER, order: "oldest" })).toBe(false)
    expect(isDefaultFilter({ ...DEFAULT_THREAD_FILTER, providers: ["kiro"] })).toBe(false)
  })
})

describe("pinned, archived and grouped threads", () => {
  const with_ = (source: Thread, changes: Partial<Session>): Thread => ({
    ...source,
    session: { ...source.session, ...changes },
  })
  const [a, b, c, d] = threads as [Thread, Thread, Thread, Thread]
  const organized = [
    with_(a, { archivedAt: "2026-11-11T00:00:00.000Z" }),
    with_(b, { archivedAt: "2026-11-11T00:00:00.000Z" }),
    c,
    with_(d, { pinnedAt: "2026-11-11T00:00:00.000Z" }),
  ]

  it("moves an archived thread to the history, unless it needs you", () => {
    expect(ids(selectThreads(organized, "", DEFAULT_THREAD_FILTER))).toEqual(["b", "d"])
    expect(ids(selectHistory(organized, "", DEFAULT_THREAD_FILTER))).toEqual(["c", "a"])
  })

  it("puts pinned threads first, then groups the rest", () => {
    const shown = selectThreads(
      threads.map((each) => (each === d ? (organized[3] ?? d) : each)),
      "",
      DEFAULT_THREAD_FILTER,
    )
    expect(
      threadSections(shown, "none", nothing).map((section) => [
        section.label,
        ids(section.threads),
      ]),
    ).toEqual([
      ["Pinned", ["d"]],
      ["Threads", ["b", "a"]],
    ])
    expect(
      threadSections(shown, "project", nothing).map((section) => [
        section.label,
        ids(section.threads),
      ]),
    ).toEqual([
      ["Pinned", ["d"]],
      ["billing-api", ["b"]],
      ["web-app", ["a"]],
    ])
    expect(
      threadSections(shown, "status", nothing).map((section) => [
        section.label,
        ids(section.threads),
      ]),
    ).toEqual([
      ["Pinned", ["d"]],
      ["Waiting for you", ["b"]],
      ["Idle", ["a"]],
    ])
  })
})

describe("attention sections", () => {
  const child = (id: string, parentId: string, status: SessionStatus): Thread => {
    const made = thread(id, web, id, status, "2026-11-10T07:00:00.000Z")
    return { ...made, session: { ...made.session, parentId: SessionId.make(parentId) } }
  }
  const sections = (
    shown: ReadonlyArray<Thread>,
    telemetry: ReadonlyMap<string, ThreadTelemetry> = nothing,
  ) =>
    threadSections(shown, "attention", telemetry).map((section) => [
      section.label,
      ids(section.threads),
    ])
  const facts = (
    id: string,
    extra: Partial<ThreadTelemetry>,
  ): readonly [string, ThreadTelemetry] => [
    id,
    {
      sessionId: SessionId.make(id),
      pending: 0,
      activity: null,
      backgroundAgents: 0,
      progress: null,
      stuck: null,
      stopped: null,
      diff: null,
      toReview: null,
      pullRequest: null,
      ...extra,
    },
  ]
  const changed = { toReview: { files: 1, additions: 1, deletions: 0, commits: 0 } }

  it("puts what needs you first, the longest waiting on top, then what runs", () => {
    const waitsLonger = thread(
      "e",
      web,
      "Pick a color",
      "waiting_for_human",
      "2026-11-10T09:00:00.000Z",
    )
    const shown = selectThreads([...threads, waitsLonger], "", DEFAULT_THREAD_FILTER)
    expect(sections(shown)).toEqual([
      ["Needs you", ["e", "b"]],
      ["Working", ["d"]],
      ["Recent", ["a"]],
    ])
  })

  it("keeps a thread beside the threads started from it", () => {
    const [a] = threads as [Thread]
    expect(sections([a, child("kid", "a", "waiting_for_human")])).toEqual([
      ["Needs you", ["kid", "a"]],
    ])
  })

  it("puts finished work under what needs you, and failing checks at the end of it", () => {
    const done = thread("done", web, "Done", "idle", "2026-11-10T06:00:00.000Z")
    const red = thread("red", web, "Red", "idle", "2026-11-10T05:00:00.000Z")
    const shown = selectThreads([...threads, done, red], "", DEFAULT_THREAD_FILTER)
    const telemetry = new Map([
      facts("done", changed),
      facts("red", {
        pullRequest: { number: 7, state: "open", ci: "failing", own: true, mergesWhenReady: false },
      }),
    ])
    expect(sections(shown, telemetry)).toEqual([
      ["Needs you", ["b", "red"]],
      ["To review", ["done"]],
      ["Working", ["d"]],
      ["Recent", ["a"]],
    ])
  })

  it("waits for the whole family before calling it ready to review", () => {
    const [a] = threads as [Thread]
    const telemetry = new Map([facts("a", changed), facts("kid", changed)])
    expect(sections([a, child("kid", "a", "running")], telemetry)).toEqual([
      ["Working", ["a", "kid"]],
    ])
    expect(sections([a, child("kid", "a", "idle")], telemetry)).toEqual([
      ["To review", ["a", "kid"]],
    ])
  })

  it("needs no heading when nothing is urgent", () => {
    expect(sections(threads.slice(0, 1))).toEqual([[undefined, ["a"]]])
  })
})

describe("readStoredFilter", () => {
  const store = (value: unknown) => {
    const entries = new Map([["humanity.threadFilter", JSON.stringify(value)]])
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, next: string) => void entries.set(key, next),
    })
  }
  afterEach(() => vi.unstubAllGlobals())

  it("moves a filter saved before the attention view onto it, once", () => {
    store({ ...DEFAULT_THREAD_FILTER, groupBy: "none", order: "oldest" })
    expect(readStoredFilter()).toMatchObject({ groupBy: "attention", order: "oldest" })
    storeFilter({ ...DEFAULT_THREAD_FILTER, groupBy: "none" })
    expect(readStoredFilter().groupBy).toBe("none")
  })

  it("keeps a grouping the human chose", () => {
    store({ ...DEFAULT_THREAD_FILTER, groupBy: "project" })
    expect(readStoredFilter().groupBy).toBe("project")
  })
})
