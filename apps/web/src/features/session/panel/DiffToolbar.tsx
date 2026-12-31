import { type DiffScope, type FileDiff, plural, type TurnChanges } from "@humanity/contracts"
import {
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  ListTree,
  MessageSquareText,
  SlidersHorizontal,
} from "lucide-react"
import type { ReactNode } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ChangeCount } from "@/features/diff/FileDiffView"
import { FILE_STATUS } from "@/features/diff/FileStatus"
import type { DiffLayout } from "@/features/diff/HunkView"
import { latestTurn, type ScopeChoice, turnOf, type TurnsByMessage } from "./diffScope.ts"

const EARLIER = "earlier"

const SCOPE_LABELS: Readonly<Record<string, string>> = {
  uncommitted: "Uncommitted",
  branch: "Branch",
  "last-turn": "Last turn",
  [EARLIER]: "Earlier turn",
}

const uncommittedNote = (files: number | undefined) =>
  files === undefined
    ? "Not in a commit yet"
    : files === 0
      ? "Everything is committed"
      : `${plural(files, "file")} not in a commit yet`

const turnNote = ({ files, additions, deletions }: TurnChanges) => (
  <>
    {plural(files, "file")} <ChangeCount added={additions} removed={deletions} />
  </>
)

export function ScopeSwitch({
  scope,
  turns,
  uncommitted,
  base,
  onChoose,
}: {
  readonly scope: DiffScope
  readonly turns: TurnsByMessage
  readonly uncommitted: number | undefined
  readonly base: string | null
  readonly onChoose: (choice: ScopeChoice) => void
}) {
  const last = latestTurn(turns)
  const turn = turnOf(scope)
  const shown = turn === undefined ? undefined : turns[turn]
  const earlier = shown !== undefined && turn !== last?.messageId ? shown : undefined
  const value = typeof scope === "string" ? scope : earlier === undefined ? "last-turn" : EARLIER
  const options: ReadonlyArray<{
    readonly value: string
    readonly note: ReactNode
    readonly disabled?: boolean
  }> = [
    { value: "uncommitted", note: uncommittedNote(uncommitted) },
    {
      value: "branch",
      note: base === null ? "With the commits not pushed yet" : `Everything since ${base}`,
    },
    {
      value: "last-turn",
      note: last === undefined ? "No turn has changed files yet" : turnNote(last),
      disabled: last === undefined,
    },
    ...(earlier === undefined ? [] : [{ value: EARLIER, note: turnNote(earlier) }]),
  ]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 h-7 shrink-0 gap-1 px-2 text-2sm font-medium"
          aria-label={`Changes shown: ${SCOPE_LABELS[value]}`}
        >
          {SCOPE_LABELS[value]}
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 dark:border-border/50">
        <DropdownMenuLabel>Changes to show</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => {
            if (next === "uncommitted" || next === "branch" || next === "last-turn") onChoose(next)
          }}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              disabled={option.disabled}
              className="pr-9 *:data-[slot=dropdown-menu-radio-item-indicator]:right-2.5"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span>{SCOPE_LABELS[option.value]}</span>
                <span className="truncate text-xs text-muted-foreground">{option.note}</span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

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
  onAskReview,
  pickAll,
  list,
}: {
  readonly layout: DiffLayout
  readonly ignoreWhitespace: boolean
  readonly onLayoutChange: (layout: DiffLayout) => void
  readonly onIgnoreWhitespaceChange: (ignore: boolean) => void
  readonly onAskReview?: (() => void) | undefined
  readonly pickAll?:
    { readonly picked: boolean; readonly onChange: (picked: boolean) => void } | undefined
  readonly list?: DiffListActions | undefined
}) {
  return (
    <DropdownMenu>
      <Hint label="View options">
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            className="relative shrink-0 text-muted-foreground"
            aria-label={ignoreWhitespace ? "View options, ignoring whitespace" : "View options"}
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
      </Hint>
      <DropdownMenuContent align="end" className="w-56">
        {onAskReview !== undefined && (
          <>
            <DropdownMenuItem onSelect={onAskReview}>
              <MessageSquareText />
              Ask for a review
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuRadioGroup
          aria-label="Diff layout"
          value={layout}
          onValueChange={(value) => {
            if (value === "unified" || value === "split") onLayoutChange(value)
          }}
        >
          <DropdownMenuRadioItem value="unified">Unified</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="split">Split</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          checked={ignoreWhitespace}
          onCheckedChange={(checked) => onIgnoreWhitespaceChange(checked === true)}
        >
          Ignore whitespace
        </DropdownMenuCheckboxItem>
        {pickAll !== undefined && (
          <DropdownMenuCheckboxItem
            checked={pickAll.picked}
            onCheckedChange={(checked) => pickAll.onChange(checked === true)}
          >
            Commit every file
          </DropdownMenuCheckboxItem>
        )}
        {list !== undefined && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <ListTree />
                Go to a file
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-80 w-80">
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
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
