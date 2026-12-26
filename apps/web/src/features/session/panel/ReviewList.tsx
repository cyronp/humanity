import type { FileDiff } from "@humanity/contracts"
import { cn } from "cn"
import { MessageSquareText } from "lucide-react"
import type { ReactNode } from "react"
import { ChangedAgain, FilePath, PickToggle, ViewedToggle } from "@/features/diff/FileDiffView"
import { FileStatusLetter } from "@/features/diff/FileStatus"
import type { ViewState } from "@/features/diff/viewedFiles"

export interface ReviewListItem {
  readonly key: string
  readonly file: FileDiff
  readonly state: ViewState
  readonly comments: number
  readonly notice?: ReactNode
  readonly picked?: boolean | undefined
}

export function ReviewList({
  items,
  current,
  onSelect,
  onViewedChange,
  onPickedChange,
}: {
  readonly items: ReadonlyArray<ReviewListItem>
  readonly current: string | undefined
  readonly onSelect: (index: number) => void
  readonly onViewedChange: (index: number, viewed: boolean) => void
  readonly onPickedChange?: ((index: number, picked: boolean) => void) | undefined
}) {
  return (
    <ul aria-label="Changed files" className="flex flex-col p-1">
      {items.map(({ key, file, state, comments, notice, picked }, index) => (
        <li
          key={key}
          className={cn(
            "@container/header flex min-h-9 items-center gap-2.5 rounded-xl px-2.5",
            key === current ? "bg-selected" : "hover:bg-foreground/5",
          )}
        >
          {onPickedChange !== undefined && (
            <PickToggle
              filePath={file.filePath}
              picked={picked === true}
              onChange={(next) => onPickedChange(index, next)}
            />
          )}
          <button
            type="button"
            onClick={() => onSelect(index)}
            aria-current={key === current ? "true" : undefined}
            title={file.filePath}
            className={cn(
              "flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-2 text-left outline-none focus-visible:underline",
              state === "viewed" && "text-muted-foreground",
            )}
          >
            <FilePath file={file} />
            {file.kind !== "modify" && <FileStatusLetter kind={file.kind} />}
            {comments > 0 && (
              <span
                className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums"
                title="Your comments on this file"
              >
                <MessageSquareText className="size-3" />
                {comments}
              </span>
            )}
            {state === "changed" && <ChangedAgain className="ml-auto" />}
          </button>
          {notice}
          <ViewedToggle
            filePath={file.filePath}
            viewed={state === "viewed"}
            onChange={(viewed) => onViewedChange(index, viewed)}
          />
        </li>
      ))}
    </ul>
  )
}
