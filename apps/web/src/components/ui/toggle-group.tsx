import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { slideSelection } from "@/lib/slideSelection"
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"

function ToggleGroup({
  className,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root>) {
  return (
    <ToggleGroupPrimitive.Root
      ref={props.type === "single" ? slideSelection : undefined}
      data-slot="toggle-group"
      className={cn(
        "isolate flex w-fit shrink-0 items-center gap-0.5 rounded-full bg-foreground/7 p-0.5",
        className,
      )}
      {...props}
    />
  )
}

const toggleGroupItemVariants = cva(
  "inline-flex items-center justify-center gap-1.5 rounded-full text-2sm whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 data-[state=on]:slide-pill data-[state=on]:font-medium data-[state=on]:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      size: {
        default: "h-7 px-2.5",
        sm: "h-6 px-2 text-xs",
      },
    },
    defaultVariants: {
      size: "default",
    },
  },
)

function ToggleGroupItem({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item> &
  VariantProps<typeof toggleGroupItemVariants>) {
  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      data-size={size}
      className={cn(toggleGroupItemVariants({ size }), className)}
      {...props}
    />
  )
}

export { ToggleGroup, ToggleGroupItem, toggleGroupItemVariants }
