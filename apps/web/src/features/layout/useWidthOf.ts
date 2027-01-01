import { useCallback, useLayoutEffect, useState } from "react"

/** A ref to put on an element, and how wide that element is. */
export const useWidthOf = () => {
  const [node, setNode] = useState<HTMLElement | null>(null)
  const [width, setWidth] = useState(0)
  const attach = useCallback((next: HTMLElement | null) => {
    setNode(next)
    setWidth(next?.offsetWidth ?? 0)
  }, [])
  useLayoutEffect(() => {
    if (node === null) return
    const observer = new ResizeObserver(() => setWidth(node.offsetWidth))
    observer.observe(node, { box: "border-box" })
    return () => observer.disconnect()
  }, [node])
  return [attach, width] as const
}
