import type { SVGProps } from "react"
import { cn } from "cn"
import { BRAND_LAYERS } from "./brandPixels.ts"

export function BrandMark({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={cn("text-brand-mark", className)}
      {...props}
    >
      {BRAND_LAYERS.map(([opacity, d]) => (
        <path key={opacity} fillOpacity={opacity} d={d} />
      ))}
    </svg>
  )
}
