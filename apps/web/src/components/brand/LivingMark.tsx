import { cn } from "cn"
import { useEffect, useRef } from "react"
import { prefersReducedMotion } from "@/lib/motion"
import { useColorTheme, useResolvedTheme } from "@/lib/theme"
import { BRAND_GRID } from "./brandPixels.ts"
import { ASSEMBLE_MS, drawMark, type MarkPointer, SHIMMER_TICK_MS } from "./markFrames.ts"

export function LivingMark({
  size,
  working = false,
  assemble = true,
  className,
}: {
  readonly size: number
  readonly working?: boolean
  readonly assemble?: boolean
  readonly className?: string
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const assembled = useRef(!assemble)
  const theme = useResolvedTheme()
  const [colorTheme] = useColorTheme()

  useEffect(() => {
    const node = canvas.current
    const context = node?.getContext("2d")
    if (node === null || context === null || context === undefined) return
    const side = Math.round(size * window.devicePixelRatio)
    node.width = side
    node.height = side
    context.fillStyle = getComputedStyle(node).color

    const still = prefersReducedMotion()
    const startedAt = performance.now()
    let pointer: MarkPointer | undefined
    let frame = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    if (still) assembled.current = true

    const paint = () => {
      const now = performance.now()
      const elapsed = now - startedAt
      if (elapsed >= ASSEMBLE_MS) assembled.current = true
      drawMark(context, side, {
        assembled: assembled.current ? undefined : elapsed,
        shimmer: working && !still ? now : undefined,
        pointer,
      })
    }
    const loop = () => {
      paint()
      if (!assembled.current) frame = requestAnimationFrame(loop)
      else if (working && !still) {
        timer = setTimeout(() => {
          frame = requestAnimationFrame(loop)
        }, SHIMMER_TICK_MS)
      }
    }
    loop()

    const onPointerMove = (event: PointerEvent) => {
      if (still) return
      const box = node.getBoundingClientRect()
      pointer = {
        x: ((event.clientX - box.left) / box.width) * BRAND_GRID,
        y: ((event.clientY - box.top) / box.height) * BRAND_GRID,
      }
      if (assembled.current) paint()
    }
    const onPointerLeave = () => {
      pointer = undefined
      if (assembled.current) paint()
    }
    node.addEventListener("pointermove", onPointerMove)
    node.addEventListener("pointerleave", onPointerLeave)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      node.removeEventListener("pointermove", onPointerMove)
      node.removeEventListener("pointerleave", onPointerLeave)
    }
  }, [size, working, theme, colorTheme])

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={cn("shrink-0 text-brand-mark", className)}
    />
  )
}
