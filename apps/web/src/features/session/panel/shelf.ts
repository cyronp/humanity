import type { BranchPublication, WorkingTreeDiff } from "@humanity/contracts"
import { readStored, writeStored, writeStoredJson } from "@/lib/storage"

export const SHELF_TOOLS = ["files", "git", "browser", "notes"] as const
export type ShelfTool = (typeof SHELF_TOOLS)[number]

export const SHELF_LABELS: Readonly<Record<ShelfTool, string>> = {
  files: "Files",
  git: "Source control",
  browser: "Browser",
  notes: "Notes",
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

const STORAGE_KEY = "humanity.shelf"
const GIT_VIEW_KEY = "humanity.git-view"

const isTool = (value: unknown): value is ShelfTool => SHELF_TOOLS.some((tool) => tool === value)

const FORMER_GIT_TOOLS: ReadonlyArray<unknown> = ["changes", "commits", "commit", "pull-request"]

export const parseShelf = (raw: string | null): ShelfState => {
  try {
    const parsed: unknown = JSON.parse(raw ?? "null")
    if (typeof parsed !== "object" || parsed === null) return DEFAULT_SHELF
    const { open, tool, split, maximized } = parsed as Record<string, unknown>
    const primary = isTool(tool)
      ? tool
      : FORMER_GIT_TOOLS.includes(tool)
        ? "git"
        : DEFAULT_SHELF.tool
    return {
      open: open === true,
      tool: primary,
      ...(isTool(split) && split !== primary ? { split } : {}),
      ...(maximized === true ? { maximized: true } : {}),
    }
  } catch {
    return DEFAULT_SHELF
  }
}

export const readStoredShelf = (wide: boolean): ShelfState => {
  const stored = parseShelf(readStored(STORAGE_KEY))
  return wide ? stored : { ...stored, open: false }
}

export const storeShelf = (shelf: ShelfState) => writeStoredJson(STORAGE_KEY, shelf)

export const parseGitView = (raw: string | null): GitView =>
  raw === "checks" ? "pull-request" : (GIT_VIEWS.find((view) => view === raw) ?? "changes")

export const readStoredGitView = (): GitView => parseGitView(readStored(GIT_VIEW_KEY))

export const storeGitView = (view: GitView) => writeStored(GIT_VIEW_KEY, view)

const withoutSplit = ({ split: _split, ...rest }: ShelfState): ShelfState => rest

const closed = ({ maximized: _maximized, ...rest }: ShelfState): ShelfState => ({
  ...rest,
  open: false,
})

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
