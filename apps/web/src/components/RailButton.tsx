import { cn } from "cn"
import type { ComponentProps } from "react"
import { IconButton } from "./IconButton.tsx"

const CLEAR_OF_THE_RAIL = 14

export function RailButton({
  active,
  className,
  side = "left",
  ...props
}: Omit<ComponentProps<typeof IconButton>, "variant" | "size"> & {
  readonly active: boolean
}) {
  return (
    <IconButton
      variant="ghost"
      size="icon"
      side={side}
      sideOffset={CLEAR_OF_THE_RAIL}
      aria-pressed={active}
      className={cn(
        "relative smooth-11! [&_svg]:size-[1.125rem]",
        active
          ? "bg-selected text-foreground hover:bg-selected dark:hover:bg-selected"
          : "text-muted-foreground",
        className,
      )}
      {...props}
    />
  )
}

export function RailCount({ count }: { readonly count: number }) {
  return (
    <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full border bg-background px-1 text-2xs leading-none font-medium text-foreground tabular-nums">
      {count > 99 ? "99+" : count}
    </span>
  )
}
