import { cn } from "cn"
import {
  type ComponentProps,
  isValidElement,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react"
import { isMac } from "@/lib/shortcuts"

export const INLINE_ICON = "mr-1 inline size-[1.1em] align-[-0.15em]"

export const CHIP =
  "rounded-sm font-medium text-file-ref decoration-current/60 underline-offset-2 outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"

export const FILE_CHIP =
  "inline-flex items-center gap-1 rounded-md border border-border/75 bg-muted/45 px-1.5 py-px align-baseline font-medium text-file-ref outline-hidden transition-colors hover:border-border hover:bg-muted/85 focus-visible:ring-2 focus-visible:ring-ring"

export function Lead({ children }: { readonly children: ReactNode }) {
  return (
    <span aria-hidden="true" className="whitespace-nowrap select-none">
      {children}
      {"\u2060"}
    </span>
  )
}

export const textOf = (node: ReactNode): string => {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(textOf).join("")
  if (isValidElement<{ readonly children?: ReactNode }>(node)) return textOf(node.props.children)
  return ""
}

export const modified = (event: MouseEvent) => event.ctrlKey || event.metaKey || event.shiftKey

export const modifierKey = () => (isMac() ? "⌘-click" : "Ctrl+click")

export function InlineAction({
  onPress,
  className,
  onClick,
  ...props
}: ComponentProps<"span"> & { readonly onPress: () => void }) {
  return (
    <span
      role="button"
      tabIndex={0}
      {...props}
      onClick={(event) => {
        onClick?.(event)
        if (getSelection()?.isCollapsed !== false) onPress()
      }}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === "Enter") onPress()
        if (event.key === " ") event.preventDefault()
      }}
      onKeyUp={(event: KeyboardEvent) => {
        if (event.key === " ") onPress()
      }}
      className={cn(CHIP, "cursor-pointer", className)}
    />
  )
}
