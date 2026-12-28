import {
  Archive,
  ChartColumn,
  CircleStop,
  Columns2,
  FolderPlus,
  FolderTree,
  GitBranch,
  GitPullRequestArrow,
  Globe,
  Hand,
  Inbox,
  ListChecks,
  Link,
  type LucideIcon,
  Maximize2,
  MessageSquare,
  Palette,
  PanelRight,
  Pin,
  ScrollText,
  Settings,
  SquarePen,
  SquareTerminal,
  StickyNote,
} from "lucide-react"
import type { PaletteCommand } from "./registry.ts"

const ICONS: Readonly<Record<string, LucideIcon>> = {
  "thread.new": SquarePen,
  "thread.next-needing-you": Hand,
  "approvals.inbox": Inbox,
  "usage.open": ChartColumn,
  "decisions.open": ScrollText,
  "project.add": FolderPlus,
  "git.checks": ListChecks,
  "shelf.files": FolderTree,
  "shelf.git": GitPullRequestArrow,
  "shelf.browser": Globe,
  "shelf.notes": StickyNote,
  "shelf.maximize": Maximize2,
  browser: Globe,
  git: GitBranch,
  panes: Columns2,
  pr: GitPullRequestArrow,
  settings: Settings,
  shelf: PanelRight,
  terminal: SquareTerminal,
  theme: Palette,
  thread: MessageSquare,
  "thread-action.open": MessageSquare,
  "thread-action.beside": Columns2,
  "thread-action.copy-link": Link,
  "thread-action.copy-branch": GitBranch,
  "thread-action.pin": Pin,
  "thread-action.archive": Archive,
  "thread-action.end": CircleStop,
}

const iconKey = (id: string): string => {
  const [family = "", name = ""] = id.split(".")
  return [id, `${family}.${name}`].find((key) => key in ICONS) ?? family
}

export const hasIcon = (command: PaletteCommand): boolean =>
  command.icon !== undefined || (command.checked === undefined && iconKey(command.id) in ICONS)

export function CommandIcon({ command }: { readonly command: PaletteCommand }) {
  if (command.icon !== undefined) return command.icon
  const Icon = command.checked === undefined ? ICONS[iconKey(command.id)] : undefined
  return Icon === undefined ? (
    <span aria-hidden className="size-4 shrink-0" />
  ) : (
    <Icon aria-hidden className="text-muted-foreground" />
  )
}
