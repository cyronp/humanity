import type { FileDiff } from "@humanity/contracts"
import { countChanges } from "@humanity/diff"
import { cn } from "cn"
import { MessageSquareText } from "lucide-react"
import type { ReactNode } from "react"
import {
  ChangeCount,
  ChangedAgain,
  folderOf,
  nameOf,
  ViewedToggle,
} from "@/features/diff/FileDiffView"
import type { ViewState } from "@/features/diff/viewedFiles"

export interface ReviewListItem {
  readonly key: string
  readonly file: FileDiff
  readonly state: ViewState
  readonly comments: number
  readonly notice?: ReactNode
}

export function ReviewList({
  items,
  current,
  onSelect,
  onViewedChange,
}: {
  readonly items: ReadonlyArray<ReviewListItem>
  readonly current: string | undefined
  readonly onSelect: (index: number) => void
  readonly onViewedChange: (index: number, viewed: boolean) => void
}) {
  return (
    <ul aria-label="Changed files" className="flex flex-col gap-px p-1.5">
      {items.map(({ key, file, state, comments, notice }, index) => (
        <li
          key={key}
          className={cn(
            "flex items-center gap-1.5 rounded-lg px-2.5 transition-colors",
            key === current ? "bg-selected" : "hover:bg-muted",
          )}
        >
          <ViewedToggle
            filePath={file.filePath}
            viewed={state === "viewed"}
            onChange={(viewed) => onViewedChange(index, viewed)}
          />
          <button
            type="button"
            onClick={() => onSelect(index)}
            aria-current={key === current ? "true" : undefined}
            title={file.filePath}
            className={cn(
              "flex min-w-0 flex-1 cursor-pointer flex-col py-1.5 text-left outline-none focus-visible:underline",
              state === "viewed" && "text-muted-foreground",
            )}
          >
            <span className="flex w-full items-center gap-2 text-sm">
              <span
                className={cn("truncate font-medium", file.kind === "delete" && "line-through")}
              >
                {nameOf(file.filePath)}
              </span>
              {comments > 0 && (
                <span
                  className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums"
                  title="Your comments on this file"
                >
                  <MessageSquareText className="size-3" />
                  {comments}
                </span>
              )}
              <span className="ml-auto shrink-0">
                <ChangeCount {...countChanges(file.hunks)} />
              </span>
            </span>
            <span className="flex w-full items-center gap-2 text-xs text-muted-foreground">
              <span className="truncate">{folderOf(file.filePath) || "/"}</span>
              {state === "changed" && <ChangedAgain className="ml-auto" />}
            </span>
          </button>
          {notice}
        </li>
      ))}
    </ul>
  )
}
