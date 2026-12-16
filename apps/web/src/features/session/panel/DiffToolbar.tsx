import type { FileDiff } from "@humanity/contracts"
import { ChevronsDownUp, ChevronsUpDown, ListTree, SlidersHorizontal } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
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
            className="absolute inset-y-0 left-0 rounded-full bg-success"
            style={{ width: `${Math.round(share * 100)}%` }}
          />
        </span>
        <span className="tabular-nums">
          {viewedCount} of {files.length} viewed
        </span>
      </div>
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
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            className="relative"
            aria-label={ignoreWhitespace ? "View options, ignoring whitespace" : "View options"}
            title="View options"
          >
            <SlidersHorizontal />
            {ignoreWhitespace && (
              <span
                aria-hidden
                className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-primary"
              />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <ListTree />
              Go to a file
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-80 w-80 overflow-y-auto">
              {files.map((file) => (
                <DropdownMenuItem
                  key={`${file.kind}:${file.filePath}`}
                  onSelect={() => onJump(file)}
                >
                  <span className={`font-mono text-xs ${FILE_STATUS[file.kind].color}`}>
                    {FILE_STATUS[file.kind].letter}
                  </span>
                  <span className="min-w-0 truncate font-mono text-xs" dir="rtl">
                    <bdi>{file.filePath}</bdi>
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onSelect={onExpandAll}>
            <ChevronsUpDown />
            Expand all
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onCollapseAll}>
            <ChevronsDownUp />
            Collapse all
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem
            checked={ignoreWhitespace}
            onCheckedChange={(checked) => onIgnoreWhitespaceChange(checked === true)}
          >
            Ignore whitespace
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
