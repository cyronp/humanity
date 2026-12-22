import { cn } from "cn"
import { useEffect, useRef } from "react"
import { useColorTheme, useResolvedTheme } from "@/lib/theme"
import { ditherMask } from "./dither.ts"

const CELL = 3

export function DitherHorizon({ className }: { readonly className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const theme = useResolvedTheme()
  const [colorTheme] = useColorTheme()

  useEffect(() => {
    const node = canvas.current
    const context = node?.getContext("2d")
    if (node === null || context === null || context === undefined) return
    const frame = node.parentElement
    if (frame === null) return
    const paint = () => {
      const columns = Math.ceil(frame.clientWidth / CELL)
      const rows = Math.ceil(frame.clientHeight / CELL)
      if (columns === 0 || rows === 0) return
      node.width = columns
      node.height = rows
      node.style.width = `${columns * CELL}px`
      node.style.height = `${rows * CELL}px`
      context.fillStyle = getComputedStyle(node).color
      ditherMask(columns, rows).forEach((lit, index) => {
        if (lit === 1) context.fillRect(index % columns, Math.floor(index / columns), 1, 1)
      })
    }
    paint()
    const observer = new ResizeObserver(paint)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [theme, colorTheme])

  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden opacity-60",
        className,
      )}
    >
      <canvas ref={canvas} className="max-w-none text-brand-mark [image-rendering:pixelated]" />
    </div>
  )
}
