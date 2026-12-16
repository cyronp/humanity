import type { FileDiff } from "@humanity/contracts"
import { ChevronsDownUp, ChevronsUpDown, ListTree, Pilcrow } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { FILE_STATUS } from "@/features/diff/FileStatus"
import type { DiffLayout } from "@/features/diff/HunkView"

export function DiffToolbar({
  files,
  viewedCount,
  layout,
  ignoreWhitespace,
  onLayoutChange,
  onIgnoreWhitespaceChange,
  onExpandAll,
  onCollapseAll,
  onJump,
}: {
  readonly files: ReadonlyArray<FileDiff>
  readonly viewedCount: number
  readonly layout: DiffLayout
  readonly ignoreWhitespace: boolean
  readonly onLayoutChange: (layout: DiffLayout) => void
  readonly onIgnoreWhitespaceChange: (ignore: boolean) => void
  readonly onExpandAll: () => void
  readonly onCollapseAll: () => void
  readonly onJump: (file: FileDiff) => void
}) {
  const share = files.length === 0 ? 0 : viewedCount / files.length
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b px-4 py-1.5">
      <div className="mr-auto flex items-center gap-2 text-xs text-muted-foreground">
        <span
          aria-hidden
          className="relative h-1.5 w-16 overflow-hidden rounded-full bg-muted"
          title={`${viewedCount} of ${files.length} files viewed`}
        >
          <span
            className="absolute inset-y-0 left-0 rounded-full bg-emerald-500"
            style={{ width: `${Math.round(share * 100)}%` }}
          />
        </span>
        <span className="tabular-nums">
          {viewedCount} / {files.length} viewed
        </span>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-xs" aria-label="Jump to a file" title="Jump to a file">
            <ListTree />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-80 w-80 overflow-y-auto">
          {files.map((file) => (
            <DropdownMenuItem key={`${file.kind}:${file.filePath}`} onSelect={() => onJump(file)}>
              <span className={`font-mono text-xs ${FILE_STATUS[file.kind].color}`}>
                {FILE_STATUS[file.kind].letter}
              </span>
              <span className="min-w-0 truncate font-mono text-xs" dir="rtl">
                <bdi>{file.filePath}</bdi>
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={onExpandAll}
        aria-label="Expand all files"
        title="Expand all"
      >
        <ChevronsUpDown />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={onCollapseAll}
        aria-label="Collapse all files"
        title="Collapse all"
      >
        <ChevronsDownUp />
      </Button>
      <Toggle
        size="sm"
        pressed={ignoreWhitespace}
        onPressedChange={onIgnoreWhitespaceChange}
        aria-label="Ignore whitespace"
        title="Ignore whitespace"
        className="h-6 px-1.5"
      >
        <Pilcrow className="size-3.5" />
      </Toggle>
      <ToggleGroup
        type="single"
        value={layout}
        onValueChange={(value) => {
          if (value === "unified" || value === "split") onLayoutChange(value)
        }}
        aria-label="Diff layout"
      >
        <ToggleGroupItem value="unified" size="sm" className="h-6 px-2 text-xs">
          Unified
        </ToggleGroupItem>
        <ToggleGroupItem value="split" size="sm" className="h-6 px-2 text-xs">
          Split
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  )
}
