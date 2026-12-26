import { type Session, SessionId, type SessionStatus } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  ALL_THREADS,
  knownPlace,
  NEEDS_YOU,
  placeFilter,
  projectsNeedingYou,
  samePlace,
  type SidebarPlace,
  threadsInPlace,
} from "@/features/sidebar/sidebarPlace"
import { DEFAULT_THREAD_FILTER, type Thread } from "@/features/sidebar/threadFilter"

const project: SidebarPlace = { kind: "project", projectId: "p1" }

describe("samePlace", () => {
  it("tells projects apart by id", () => {
    expect(samePlace(project, { kind: "project", projectId: "p1" })).toBe(true)
    expect(samePlace(project, { kind: "project", projectId: "p2" })).toBe(false)
    expect(samePlace(ALL_THREADS, NEEDS_YOU)).toBe(false)
  })
})

describe("knownPlace", () => {
  it("falls back to every thread when the project is gone", () => {
    expect(knownPlace(project, [])).toEqual(ALL_THREADS)
    expect(knownPlace(NEEDS_YOU, [])).toEqual(NEEDS_YOU)
  })
})

describe("placeFilter", () => {
  const filter = { ...DEFAULT_THREAD_FILTER, projectIds: ["p2"], order: "oldest" as const }

  it("keeps the filter for every thread", () => {
    expect(placeFilter(filter, ALL_THREADS)).toBe(filter)
  })

  it("swaps the projects for the one picked and keeps the rest", () => {
    expect(placeFilter(filter, project)).toEqual({ ...filter, projectIds: ["p1"] })
  })

  it("lists all that needs you, whatever the filter hides", () => {
    expect(placeFilter({ ...filter, statuses: ["idle"] }, NEEDS_YOU)).toBe(DEFAULT_THREAD_FILTER)
  })
})

describe("threadsInPlace", () => {
  const thread = (id: string, projectId: string, status: SessionStatus) =>
    ({ session: { id: SessionId.make(id), projectId, status } }) as unknown as Thread
  const threads = [
    thread("asks", "p1", "waiting_for_human"),
    thread("red", "p2", "idle"),
    thread("done", "p3", "idle"),
  ]
  const telemetry = new Map([
    [
      "red",
      {
        sessionId: SessionId.make("red"),
        pending: 0,
        activity: null,
        backgroundAgents: 0,
        diff: null,
        toReview: null,
        pullRequest: { number: 7, state: "open", ci: "failing", own: true, mergesWhenReady: false },
      } as const,
    ],
  ])
  const ids = (found: ReadonlyArray<Thread>) => found.map(({ session }) => session.id)

  it("keeps the threads that ask, stopped or have failing checks in Needs you", () => {
    expect(ids(threadsInPlace(threads, NEEDS_YOU, telemetry))).toEqual(["asks", "red"])
    expect(threadsInPlace(threads, ALL_THREADS, telemetry)).toBe(threads)
  })

  it("marks the projects they belong to", () => {
    const sessions = threads.map(({ session }) => session) as ReadonlyArray<Session>
    expect(projectsNeedingYou(sessions, telemetry)).toEqual(new Set(["p1", "p2"]))
  })
})
