import type { FileDiff } from "@humanity/contracts"
import { countChanges } from "@humanity/diff"
import { cn } from "cn"
import type { ReactNode } from "react"
import { FileTypeIcon } from "@/features/chat/FileTypeIcon"
import {
  ChangeCount,
  ChangedAgain,
  CommentCount,
  folderOf,
  nameOf,
  PickToggle,
  ViewedToggle,
} from "@/features/diff/FileDiffView"
import { FileStatusLetter } from "@/features/diff/FileStatus"
import type { ViewState } from "@/features/diff/viewedFiles"

export interface ReviewListItem {
  readonly key: string
  readonly file: FileDiff
  readonly state: ViewState
  readonly comments: { readonly count: number; readonly title: string } | undefined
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
    <ul aria-label="Changed files" className="flex flex-col py-1.25">
      {items.map(({ key, file, state, comments, notice, picked = true }, index) => {
        const folder = folderOf(file.filePath).slice(0, -1)
        return (
          <li
            key={key}
            className={cn(
              "group/header @container/header relative flex min-h-7.5 items-center gap-2 px-3.5 text-2sm",
              key === current ? "bg-selected" : "hover:bg-foreground/5",
            )}
          >
            <span className="relative flex size-4 shrink-0 items-center justify-center">
              {onPickedChange !== undefined && (
                <PickToggle
                  filePath={file.filePath}
                  picked={picked}
                  onChange={(next) => onPickedChange(index, next)}
                  className={cn(
                    "absolute inset-0 z-10",
                    picked &&
                      "opacity-0 group-hover/header:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
                  )}
                />
              )}
              <FileTypeIcon
                path={file.filePath}
                className={cn(
                  "size-3.5",
                  onPickedChange !== undefined &&
                    (picked
                      ? "group-hover/header:opacity-0 peer-focus-visible:opacity-0 pointer-coarse:opacity-0"
                      : "opacity-0"),
                )}
              />
            </span>
            <button
              type="button"
              onClick={() => onSelect(index)}
              aria-current={key === current ? "true" : undefined}
              title={
                file.previousPath === undefined
                  ? file.filePath
                  : `${file.filePath}, from ${file.previousPath}`
              }
              className={cn(
                "flex min-w-0 flex-1 cursor-pointer items-baseline gap-2 py-1.25 text-left outline-none focus-visible:underline",
                (state === "viewed" || !picked) && "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "max-w-full shrink-0 truncate",
                  key === current && "font-medium",
                  file.kind === "delete" && "line-through",
                )}
              >
                {nameOf(file.filePath)}
              </span>
              {folder !== "" && (
                <span className="min-w-0 truncate text-xs text-muted-foreground">{folder}</span>
              )}
            </button>
            {state === "changed" && <ChangedAgain />}
            {comments !== undefined && <CommentCount {...comments} />}
            {notice}
            {file.kind !== "modify" && <FileStatusLetter kind={file.kind} />}
            <ChangeCount {...countChanges(file.hunks)} />
            <ViewedToggle
              filePath={file.filePath}
              viewed={state === "viewed"}
              onChange={(viewed) => onViewedChange(index, viewed)}
              className={
                state === "viewed"
                  ? undefined
                  : "opacity-0 group-hover/header:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
              }
            />
          </li>
        )
      })}
    </ul>
  )
}
