import {
  DEFAULT_PROJECT_SETTINGS,
  type Project,
  ProjectId,
  type Session,
  SessionId,
  type SessionStatus,
  type SidebarGroup,
  type ThreadTelemetry,
} from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  groupChoices,
  groupThreads,
  layoutOrder,
  layoutThreads,
  sidebarLayout,
} from "@/features/sidebar/sidebarGroups"
import { DEFAULT_THREAD_FILTER, type Thread } from "@/features/sidebar/threadFilter"
import { numberedThreads } from "@/features/sidebar/threadNumbers"

const project: Project = {
  id: ProjectId.make("p1"),
  name: "web-app",
  localPath: "/repos/web-app",
  githubFullName: null,
  gitlab: null,
  defaultBranch: "main",
  defaultAutonomy: null,
  settings: DEFAULT_PROJECT_SETTINGS,
  createdAt: "2026-11-01T00:00:00.000Z",
}

const thread = (
  id: string,
  updatedAt: string,
  options: {
    readonly group?: string
    readonly status?: SessionStatus
    readonly pinned?: boolean
  } = {},
): Thread => {
  const session: Session = {
    id: SessionId.make(id),
    projectId: project.id,
    provider: "claude-code",
    sdkSessionId: null,
    title: id,
    branch: "main",
    worktreePath: project.localPath,
    inWorktree: false,
    origin: "humanity",
    model: null,
    effort: null,
    autonomy: "auto",
    status: options.status ?? "idle",
    sidebarGroupId: options.group ?? null,
    pinnedAt: options.pinned === true ? updatedAt : null,
    createdAt: updatedAt,
    updatedAt,
  }
  return { session, project }
}

const group = (id: string, parentId: string | null, position: number): SidebarGroup => ({
  id,
  name: id,
  parentId,
  position,
  createdAt: "2026-12-01T00:00:00.000Z",
})

const nothing = new Map<string, ThreadTelemetry>()

const groups = [
  group("personal", null, 1),
  group("work", null, 0),
  group("acme", "work", 0),
  group("empty", null, 2),
]

const threads = [
  thread("a", "2026-12-10T10:00:00.000Z", { group: "acme", status: "waiting_for_human" }),
  thread("b", "2026-12-10T09:00:00.000Z", { group: "work", status: "error" }),
  thread("c", "2026-12-10T08:00:00.000Z", { group: "personal" }),
  thread("d", "2026-12-10T07:00:00.000Z"),
  thread("e", "2026-12-10T06:00:00.000Z", { group: "gone" }),
  thread("f", "2026-12-10T05:00:00.000Z", { group: "work", pinned: true }),
]

describe("groupThreads", () => {
  it("nests groups by position and counts every level", () => {
    const { groups: nodes, ungrouped } = groupThreads(threads, groups, true, nothing)
    expect(nodes.map((node) => node.group.id)).toEqual(["work", "personal", "empty"])
    const [work] = nodes
    expect(work?.groups.map((node) => [node.group.id, node.depth])).toEqual([["acme", 1]])
    expect(work).toMatchObject({ count: 3, waiting: 1, stopped: 1, failing: 0 })
    expect(ungrouped.map((each) => each.session.id)).toEqual(["d", "e"])
  })

  it("hides groups with nothing that matches while narrowed", () => {
    const { groups: nodes } = groupThreads(threads.slice(0, 1), groups, false, nothing)
    expect(nodes.map((node) => node.group.id)).toEqual(["work"])
  })
})

describe("sidebarLayout", () => {
  it("puts pinned threads first and the ungrouped last, without a heading", () => {
    const layout = sidebarLayout(threads, "none", groups, true, nothing)
    expect(layout.head.map((section) => section.label)).toEqual(["Pinned"])
    expect(layout.tail).toEqual([
      { key: "ungrouped", label: undefined, threads: [threads[3], threads[4]] },
    ])
    const closed = new Set(["acme"])
    expect(layoutThreads(layout, closed).map((node) => node.thread.session.id)).toEqual([
      "f",
      "b",
      "c",
      "d",
      "e",
    ])
  })

  it("lifts ungrouped threads that need the human above their groups", () => {
    const asking = thread("g", "2026-12-10T04:00:00.000Z", { status: "waiting_for_human" })
    const layout = sidebarLayout([...threads, asking], "attention", groups, true, nothing)
    expect(layout.head.map((section) => section.label)).toEqual(["Pinned", "Needs you"])
    expect(layout.head[1]?.threads).toEqual([asking])
    expect(layout.groups?.map((node) => node.group.id)).toEqual(["work", "personal", "empty"])
    expect(layout.tail.map((section) => [section.label, section.threads])).toEqual([
      ["Recent", [threads[3], threads[4]]],
    ])
  })

  it("orders headings and threads as they are drawn", () => {
    const layout = sidebarLayout(threads, "none", groups, true, nothing)
    const order = layoutOrder(layout).split(" ")
    expect(order.at(0)).toBe("pinned")
    expect(order.slice(-3)).toEqual(["ungrouped", "d", "e"])
    expect(new Set(order).size).toBe(order.length)
  })

  it("leaves the human's groups out when grouped by project", () => {
    expect(sidebarLayout(threads, "project", groups, true, nothing).groups).toBeUndefined()
  })
})

describe("numberedThreads with groups", () => {
  it("follows the group tree and skips closed groups", () => {
    const filter = { ...DEFAULT_THREAD_FILTER }
    expect(
      numberedThreads(threads, filter, nothing, groups, new Set(["work"])).map((each) => each.id),
    ).toEqual(["f", "c", "d", "e"])
  })
})

describe("groupChoices", () => {
  it("lists groups in tree order with their depth", () => {
    expect(groupChoices(groups).map(({ group, depth }) => `${depth}:${group.id}`)).toEqual([
      "0:work",
      "1:acme",
      "0:personal",
      "0:empty",
    ])
  })
})
