import { useCallback, useEffect, useState } from "react"

export const useIsWide = (min: number) => {
  const [element, setElement] = useState<HTMLElement | null>(null)
  const [wide, setWide] = useState(false)
  const attach = useCallback(
    (node: HTMLElement | null) => {
      setElement(node)
      if (node !== null) setWide(node.offsetWidth >= min)
    },
    [min],
  )
  useEffect(() => {
    if (element === null) return
    const observer = new ResizeObserver(() => setWide(element.offsetWidth >= min))
    observer.observe(element)
    return () => observer.disconnect()
  }, [element, min])
  return [attach, wide] as const
}
