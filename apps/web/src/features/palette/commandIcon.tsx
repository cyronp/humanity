import {
  ChartColumn,
  FolderPlus,
  FolderTree,
  GitBranch,
  GitPullRequestArrow,
  Globe,
  Hand,
  Inbox,
  ListChecks,
  type LucideIcon,
  Maximize2,
  MessageSquare,
  Palette,
  PanelRight,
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
  pr: GitPullRequestArrow,
  settings: Settings,
  shelf: PanelRight,
  terminal: SquareTerminal,
  theme: Palette,
  thread: MessageSquare,
}

const iconKey = (id: string): string => {
  const [family = "", name = ""] = id.split(".")
  return [id, `${family}.${name}`].find((key) => key in ICONS) ?? family
}

export function CommandIcon({ command }: { readonly command: PaletteCommand }) {
  if (command.icon !== undefined) return command.icon
  const Icon = command.checked === undefined ? ICONS[iconKey(command.id)] : undefined
  return Icon === undefined ? (
    <span aria-hidden className="size-4 shrink-0" />
  ) : (
    <Icon aria-hidden className="text-muted-foreground" />
  )
}
