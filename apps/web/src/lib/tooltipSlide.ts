import { prefersReducedMotion } from "./motion.ts"

const SLIDE = { duration: 150, easing: "cubic-bezier(0.4, 0, 0.2, 1)" }

export type TooltipBox = Pick<DOMRect, "left" | "right" | "top" | "bottom">

const across = (
  align: string | undefined,
  from: readonly [start: number, end: number],
  to: readonly [start: number, end: number],
) => {
  if (align === "start") return from[0] - to[0]
  if (align === "end") return from[1] - to[1]
  return (from[0] + from[1] - to[0] - to[1]) / 2
}

export const slideOffset = (
  from: TooltipBox,
  to: TooltipBox,
  side: string | undefined,
  align?: string,
): { readonly x: number; readonly y: number } => {
  const x = across(align, [from.left, from.right], [to.left, to.right])
  const y = across(align, [from.top, from.bottom], [to.top, to.bottom])
  switch (side) {
    case "top":
      return { x, y: from.bottom - to.bottom }
    case "left":
      return { x: from.right - to.right, y }
    case "right":
      return { x: from.left - to.left, y }
    default:
      return { x, y: from.top - to.top }
  }
}

let shown: HTMLElement | null = null

const samePlacement = (a: HTMLElement, b: HTMLElement) =>
  a.dataset["side"] === b.dataset["side"] && a.dataset["align"] === b.dataset["align"]

const slide = (from: HTMLElement, to: HTMLElement) => {
  if (!from.isConnected || !to.isConnected || prefersReducedMotion()) return
  if (!samePlacement(from, to)) return
  const start = from.getBoundingClientRect()
  to.getAnimations().forEach((animation) => animation.finish())
  const end = to.getBoundingClientRect()
  if (start.width === 0 || end.width === 0) return
  const { x, y } = slideOffset(start, end, to.dataset["side"], to.dataset["align"])
  from.style.visibility = "hidden"
  to.animate({ translate: [`${x}px ${y}px`, "0px 0px"] }, SLIDE)
}

export const slideFromLastTooltip = (node: HTMLElement | null) => {
  if (node === null) return
  const onStateChange = () => {
    if (node.dataset["state"] === "closed" || shown === node) return
    const from = shown
    shown = node
    node.style.visibility = ""
    if (from !== null) requestAnimationFrame(() => slide(from, node))
  }
  onStateChange()
  const observer = new MutationObserver(onStateChange)
  observer.observe(node, { attributeFilter: ["data-state"] })
  return () => {
    observer.disconnect()
    if (shown === node && !node.isConnected) shown = null
  }
}
