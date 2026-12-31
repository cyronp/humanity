import { cn } from "cn"
import type { CSSProperties } from "react"
import type { BrandIcon } from "./brandIcons.ts"
import { toneClass } from "./brandTone.ts"

export function SiteIcon({
  icon,
  className,
}: {
  readonly icon: BrandIcon
  readonly className?: string
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="currentColor"
      style={{ "--brand-icon": icon.hex } as CSSProperties}
      className={cn(toneClass[icon.tone], className)}
    >
      <path d={icon.path} />
    </svg>
  )
}
