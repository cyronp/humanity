import { cn } from "cn"
import { useEffect, useRef } from "react"
import { prefersReducedMotion } from "@/lib/motion"
import { useColorTheme, useResolvedTheme } from "@/lib/theme"
import { ditherAlpha, horizonAt } from "./dither.ts"

const CELL = 3
const TICK_MS = 50

export function DitherHorizon({ className }: { readonly className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const theme = useResolvedTheme()
  const [colorTheme] = useColorTheme()

  useEffect(() => {
    const node = canvas.current
    const context = node?.getContext("2d")
    const box = node?.parentElement
    if (node === null || context == null || box == null) return
    const still = prefersReducedMotion()
    let image: ImageData | undefined
    let frame = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    const paint = () => {
      if (image === undefined) return
      const { data, width, height } = image
      const seconds = still ? 0 : performance.now() / 1000
      ditherAlpha(width, height, horizonAt(seconds)).forEach((alpha, index) => {
        data[index * 4 + 3] = alpha
      })
      context.putImageData(image, 0, 0)
    }
    const resize = () => {
      const columns = Math.ceil(box.clientWidth / CELL)
      const rows = Math.ceil(box.clientHeight / CELL)
      image = undefined
      if (columns === 0 || rows === 0) return
      node.width = columns
      node.height = rows
      node.style.width = `${columns * CELL}px`
      node.style.height = `${rows * CELL}px`
      context.fillStyle = getComputedStyle(node).color
      context.fillRect(0, 0, columns, rows)
      image = context.getImageData(0, 0, columns, rows)
      paint()
    }
    const loop = () => {
      paint()
      timer = setTimeout(() => {
        frame = requestAnimationFrame(loop)
      }, TICK_MS)
    }

    resize()
    if (!still) loop()
    const observer = new ResizeObserver(resize)
    observer.observe(box)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [theme, colorTheme])

  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden opacity-90 motion-safe:animate-in motion-safe:duration-1000 motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-8",
        className,
      )}
    >
      <canvas ref={canvas} className="max-w-none text-brand-mark [image-rendering:pixelated]" />
    </div>
  )
}
