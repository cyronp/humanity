import { describe, expect, it } from "vitest"
import {
  ALL_THREADS,
  knownPlace,
  NEEDS_YOU,
  placeFilter,
  samePlace,
  type SidebarPlace,
} from "@/features/sidebar/sidebarPlace"
import { DEFAULT_THREAD_FILTER } from "@/features/sidebar/threadFilter"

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
    const placed = placeFilter({ ...filter, statuses: ["idle"] }, NEEDS_YOU)
    expect(placed.projectIds).toEqual([])
    expect(placed.statuses).toEqual(["waiting_for_human", "error"])
  })
})
