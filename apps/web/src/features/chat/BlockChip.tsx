import {
  CircleDot,
  ClipboardList,
  ListChecks,
  type LucideIcon,
  MessageSquare,
  MousePointerClick,
  Quote,
  ScrollText,
  SquareTerminal,
  TextCursorInput,
  TriangleAlert,
  X,
} from "lucide-react"
import { useState } from "react"
import { Hint } from "@/components/Hint"
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/attachment"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import type { BlockKind, BlockLabel } from "./blocks.ts"

const ICON: Readonly<Record<BlockKind, LucideIcon>> = {
  checks: ListChecks,
  comments: MessageSquare,
  issue: CircleDot,
  terminal: SquareTerminal,
  page: TriangleAlert,
  element: MousePointerClick,
  log: ScrollText,
  paste: ClipboardList,
  citation: Quote,
}

export const CHIP =
  "smooth-12! h-12 max-w-56 min-w-0 flex-nowrap gap-2 bg-background has-data-[slot=attachment-content]:px-1"
export const CHIP_MEDIA = "smooth-7! group-data-[size=xs]/attachment:w-10"
export const CHIP_TEXT =
  "text-xs [[data-slot=attachment]:not(:has([data-slot=attachment-actions]))_&]:pr-2"

export function BlockChip({
  block,
  disabled = false,
  onUnfold,
  onRemove,
}: {
  readonly block: BlockLabel & { readonly text: string }
  readonly disabled?: boolean
  readonly onUnfold?: () => void
  readonly onRemove?: () => void
}) {
  const [open, setOpen] = useState(false)
  const Icon = ICON[block.kind]
  return (
    <Attachment size="xs" className={CHIP}>
      <Popover open={open} onOpenChange={setOpen}>
        <Hint label="Preview">
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`${block.title}: read it`}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <AttachmentMedia className={CHIP_MEDIA}>
                <Icon className="size-4 text-muted-foreground" />
              </AttachmentMedia>
              <AttachmentContent className={CHIP_TEXT}>
                <AttachmentTitle>{block.title}</AttachmentTitle>
                {block.detail !== undefined && (
                  <AttachmentDescription className="mt-0">{block.detail}</AttachmentDescription>
                )}
              </AttachmentContent>
            </button>
          </PopoverTrigger>
        </Hint>
        <PopoverContent
          side="top"
          align="start"
          className="w-120 max-w-[calc(100vw-2rem)] gap-2 p-3"
        >
          <PopoverHeader>
            <PopoverTitle>{block.title}</PopoverTitle>
          </PopoverHeader>
          <ScrollArea className="well smooth-12" viewportClassName="max-h-64">
            <pre className="p-2.5 font-mono text-xs wrap-anywhere whitespace-pre-wrap">
              {block.text}
            </pre>
          </ScrollArea>
          {onUnfold !== undefined && block.kind !== "paste" && (
            <Button
              type="button"
              size="sm"
              variant="muted"
              className="-ml-1 self-start rounded-full"
              disabled={disabled}
              onClick={() => {
                setOpen(false)
                onUnfold()
              }}
            >
              <TextCursorInput />
              Edit it in the box
            </Button>
          )}
        </PopoverContent>
      </Popover>
      {onRemove !== undefined && (
        <AttachmentActions>
          {block.kind === "paste" && onUnfold !== undefined && (
            <Hint label="Paste as text">
              <AttachmentAction
                variant="muted"
                aria-label="Paste as text"
                disabled={disabled}
                onClick={onUnfold}
              >
                <TextCursorInput className="size-3.5" />
              </AttachmentAction>
            </Hint>
          )}
          <Hint label="Remove">
            <AttachmentAction
              variant="muted"
              aria-label={`Remove ${block.title}`}
              disabled={disabled}
              onClick={onRemove}
            >
              <X className="size-4" />
            </AttachmentAction>
          </Hint>
        </AttachmentActions>
      )}
    </Attachment>
  )
}
