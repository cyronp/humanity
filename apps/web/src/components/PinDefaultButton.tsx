import { cn } from "cn"
import { Pin } from "lucide-react"
import { RowToggle } from "@/components/RowToggle"

export function PinDefaultButton({
  label,
  pinned,
  disabled = false,
  onToggle,
  className,
}: {
  readonly label: string
  readonly pinned: boolean
  readonly disabled?: boolean
  readonly onToggle: () => void
  readonly className?: string
}) {
  return (
    <RowToggle
      label={
        pinned
          ? `Unpin ${label} as the default for new threads`
          : `Pin ${label} as the default for new threads`
      }
      pressed={pinned}
      disabled={disabled}
      onToggle={onToggle}
      className={cn(
        pinned
          ? "w-auto gap-1 px-1.5"
          : "opacity-0 focus-visible:opacity-100 pointer-coarse:opacity-100 [[data-highlighted]>&]:opacity-100 [:hover>&]:opacity-100",
        className,
      )}
    >
      <Pin className={cn("size-3.5", pinned && "fill-current")} />
      {pinned && <span className="text-xs">Default</span>}
    </RowToggle>
  )
}
