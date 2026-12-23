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

export interface DiffListActions {
  readonly files: ReadonlyArray<FileDiff>
  readonly onExpandAll: () => void
  readonly onCollapseAll: () => void
  readonly onJump: (file: FileDiff) => void
}

export function DiffOptions({
  layout,
  ignoreWhitespace,
  onLayoutChange,
  onIgnoreWhitespaceChange,
  list,
}: {
  readonly layout: DiffLayout
  readonly ignoreWhitespace: boolean
  readonly onLayoutChange: (layout: DiffLayout) => void
  readonly onIgnoreWhitespaceChange: (ignore: boolean) => void
  readonly list?: DiffListActions | undefined
}) {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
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
          {list !== undefined && (
            <>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <ListTree />
                  Go to a file
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="max-h-80 w-80 overflow-y-auto">
                  {list.files.map((file) => (
                    <DropdownMenuItem
                      key={`${file.kind}:${file.filePath}`}
                      onSelect={() => list.onJump(file)}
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
              <DropdownMenuItem onSelect={list.onExpandAll}>
                <ChevronsUpDown />
                Expand all
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={list.onCollapseAll}>
                <ChevronsDownUp />
                Collapse all
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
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
