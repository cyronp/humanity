import { Pencil, Quote } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import type { DraftBlock } from "./blocks.ts"

export function DraftCitation({
  block,
  disabled,
  onSave,
  onRemove,
  onDone,
}: {
  readonly block: DraftBlock
  readonly disabled: boolean
  readonly onSave: (text: string) => void
  readonly onRemove: () => void
  readonly onDone: () => void
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(block.text)
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setText(block.text)
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Edit citation: ${block.detail}`}
          disabled={disabled}
          className="flex min-w-0 max-w-64 items-center gap-1 rounded-sm text-left text-sm font-medium text-file-ref outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Quote className="size-3.5 shrink-0" />
          <span className="truncate">{block.detail}</span>
          <Pencil className="ml-0.5 size-3 shrink-0" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        aria-label="Edit citation"
        className="w-96 max-w-[calc(100vw-2rem)]"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          onDone()
        }}
      >
        <Textarea
          aria-label="Quoted text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="max-h-56 resize-none"
        />
        <div className="flex gap-1.5">
          <Button type="button" variant="muted" size="sm" disabled={disabled} onClick={onRemove}>
            Remove
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={disabled || !text.trim()}
            onClick={() => {
              onSave(text)
              setOpen(false)
            }}
          >
            Save
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
