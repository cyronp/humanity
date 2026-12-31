import { cn } from "cn"
import { type ComponentProps, useState } from "react"
import { Frozen } from "./Frozen.tsx"

export function Reveal({
  open,
  enter = "fade-in-0",
  leave = "fade-out-0",
  className,
  children,
  ...props
}: ComponentProps<"div"> & {
  readonly open: boolean
  readonly enter?: string
  readonly leave?: string
}) {
  const [mounted, setMounted] = useState(open)
  if (open && !mounted) setMounted(true)
  if (!open && !mounted) return null
  return (
    <div
      {...props}
      inert={!open}
      data-leaving={open ? undefined : ""}
      className={cn(
        "duration-150 ease-out",
        open ? cn("animate-in", enter) : cn("animate-out fill-mode-forwards", leave),
        className,
      )}
      onAnimationEnd={(event) => {
        if (!open && event.target === event.currentTarget) setMounted(false)
      }}
    >
      <Frozen frozen={!open}>{children}</Frozen>
    </div>
  )
}
