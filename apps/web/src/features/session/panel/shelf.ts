import { type BranchPublication, isNoProject, type WorkingTreeDiff } from "@humanity/contracts"
import type { ShortcutId } from "@/lib/shortcuts"
import { threadMemory, type ThreadMemory } from "@/lib/threadMemory"

export const SHELF_TOOLS = ["files", "git", "browser", "notes"] as const
export type ShelfTool = (typeof SHELF_TOOLS)[number]

export const NO_PROJECT_TOOLS: ReadonlyArray<ShelfTool> = SHELF_TOOLS.filter(
  (tool) => tool !== "git",
)

export const toolsOf = (projectId: string): ReadonlyArray<ShelfTool> =>
  isNoProject(projectId) ? NO_PROJECT_TOOLS : SHELF_TOOLS

export const SHELF_LABELS: Readonly<Record<ShelfTool, string>> = {
  files: "Files",
  git: "Source control",
  browser: "Browser",
  notes: "Notes",
}

export const SHELF_SHORTCUTS: Partial<Record<ShelfTool, ShortcutId>> = {
  files: "tool.files",
  git: "tool.git",
  browser: "tool.browser",
}

export const GIT_VIEWS = ["changes", "commits", "pull-request"] as const
export type GitView = (typeof GIT_VIEWS)[number]

export const GIT_VIEW_LABELS: Readonly<Record<GitView, string>> = {
  changes: "Changes",
  commits: "Commits",
  "pull-request": "Pull request",
}

export interface ShelfState {
  readonly open: boolean
  readonly tool: ShelfTool
  readonly split?: ShelfTool | undefined
  readonly maximized?: boolean | undefined
}

export const DEFAULT_SHELF: ShelfState = { open: false, tool: "git" }

const isTool = (value: unknown): value is ShelfTool => SHELF_TOOLS.some((tool) => tool === value)

export const parseShelf = (value: unknown): ShelfState => {
  if (typeof value !== "object" || value === null) return DEFAULT_SHELF
  const { open, tool, split, maximized } = value as Record<string, unknown>
  const primary = isTool(tool) ? tool : DEFAULT_SHELF.tool
  return {
    open: open === true,
    tool: primary,
    ...(isTool(split) && split !== primary ? { split } : {}),
    ...(maximized === true ? { maximized: true } : {}),
  }
}

const shelves = threadMemory("humanity.shelves", parseShelf, (shelf) => shelf.open)

export const shelfMemory = (wide: () => boolean): ThreadMemory<ShelfState> => ({
  read: (thread) => {
    const stored = shelves.read(thread)
    return wide() ? stored : { ...stored, open: false }
  },
  write: shelves.write,
})

export const parseGitView = (value: unknown): GitView =>
  GIT_VIEWS.find((view) => view === value) ?? "changes"

export const gitViews = threadMemory(
  "humanity.git-views",
  parseGitView,
  (view) => view !== "changes",
)

const withoutSplit = ({ split: _split, ...rest }: ShelfState): ShelfState => rest

const closed = ({ maximized: _maximized, ...rest }: ShelfState): ShelfState => ({
  ...rest,
  open: false,
})

export const fitShelf = (shelf: ShelfState, tools: ReadonlyArray<ShelfTool>): ShelfState => {
  const splitFits = shelf.split === undefined || tools.includes(shelf.split)
  if (tools.includes(shelf.tool)) return splitFits ? shelf : withoutSplit(shelf)
  const [first = shelf.tool] = tools
  return { ...withoutSplit(shelf), tool: (splitFits ? shelf.split : undefined) ?? first }
}

export const toggleTool = (shelf: ShelfState, tool: ShelfTool): ShelfState => {
  if (!shelf.open) return { ...withoutSplit(shelf), open: true, tool }
  if (shelf.split === tool) return withoutSplit(shelf)
  if (shelf.tool === tool) {
    return shelf.split === undefined ? closed(shelf) : { ...withoutSplit(shelf), tool: shelf.split }
  }
  return { ...shelf, tool }
}

export const openTool = (shelf: ShelfState, tool: ShelfTool): ShelfState =>
  shelf.open && (shelf.tool === tool || shelf.split === tool)
    ? shelf
    : { ...shelf, open: true, tool }

export const openBeside = (shelf: ShelfState, tool: ShelfTool): ShelfState => {
  if (!shelf.open) return { ...withoutSplit(shelf), open: true, tool }
  if (shelf.tool === tool || shelf.split === tool) return shelf
  return { ...shelf, split: tool }
}

export const shelfTools = (shelf: ShelfState): ReadonlyArray<ShelfTool> =>
  shelf.split === undefined || shelf.split === shelf.tool ? [shelf.tool] : [shelf.tool, shelf.split]

export interface ShelfBadge {
  readonly count: number
  readonly label: string
}

export const shelfBadges = (
  diff: WorkingTreeDiff | undefined,
  publication: BranchPublication | undefined,
): Partial<Record<ShelfTool, ShelfBadge>> => {
  if (diff !== undefined && diff.files.length > 0) {
    return { git: { count: diff.files.length, label: `${diff.files.length} changed` } }
  }
  if (publication !== undefined && publication.upstream !== null && publication.ahead > 0) {
    return { git: { count: publication.ahead, label: `${publication.ahead} to push` } }
  }
  return {}
}
