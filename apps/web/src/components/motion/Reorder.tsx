import { Component, type ReactNode, type RefObject } from "react"
import { BASE_MS, EASE_OUT, fadeOutCopy, prefersReducedMotion, SLOW_MS } from "@/lib/motion"

interface Place {
  readonly node: HTMLElement
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

type Places = ReadonlyMap<string, Place>

export type Shift =
  { readonly _tag: "move"; readonly x: number; readonly y: number } | { readonly _tag: "appear" }

export const shiftOf = (
  before: Pick<Place, "left" | "top"> | undefined,
  after: Pick<Place, "left" | "top">,
  screen: number,
): Shift | undefined => {
  if (before === undefined) return { _tag: "appear" }
  const x = before.left - after.left
  const y = before.top - after.top
  if (Math.abs(x) < 1 && Math.abs(y) < 1) return undefined
  return Math.abs(y) > screen ? { _tag: "appear" } : { _tag: "move", x, y }
}

export const keepsMost = (before: ReadonlySet<string>, after: ReadonlySet<string>): boolean => {
  if (before.size === 0 || after.size === 0) return false
  const kept = [...before].filter((key) => after.has(key)).length
  return kept * 2 >= Math.max(before.size, after.size) || before.size + after.size - kept * 2 <= 1
}

const KEY = "data-motion-key"

export class Reorder extends Component<{
  readonly order: string
  readonly list: RefObject<HTMLElement | null>
  readonly still?: boolean
  readonly children: ReactNode
}> {
  private moving: ReadonlyArray<Animation> = []

  private measure(): Places {
    const list = this.props.list.current
    const places = new Map<string, Place>()
    if (list === null) return places
    const origin = list.getBoundingClientRect()
    for (const node of list.querySelectorAll<HTMLElement>(`[${KEY}]`)) {
      const key = node.getAttribute(KEY)
      if (key === null || node.dataset["ghost"] !== undefined) continue
      const box = node.getBoundingClientRect()
      if (box.width === 0 || box.bottom < 0 || box.top > window.innerHeight) continue
      places.set(key, {
        node,
        left: box.left - origin.left,
        top: box.top - origin.top,
        width: box.width,
        height: box.height,
      })
    }
    return places
  }

  override getSnapshotBeforeUpdate(previous: Reorder["props"]): Places | null {
    if (previous.order === this.props.order || this.props.still || previous.still) return null
    return prefersReducedMotion() ? null : this.measure()
  }

  override componentDidUpdate(_: unknown, __: unknown, before: Places | null) {
    const list = this.props.list.current
    if (before === null || list === null) return
    for (const animation of this.moving) animation.cancel()
    this.moving = []
    const after = this.measure()
    if (!keepsMost(new Set(before.keys()), new Set(after.keys()))) return
    const moving: Array<Animation> = []
    for (const [key, place] of after) {
      const shift = shiftOf(before.get(key), place, window.innerHeight)
      if (shift === undefined) continue
      const animation = place.node.animate(
        shift._tag === "move"
          ? { translate: [`${shift.x}px ${shift.y}px`, "0px 0px"] }
          : { opacity: [0, 1] },
        { duration: shift._tag === "move" ? SLOW_MS : BASE_MS, easing: EASE_OUT },
      )
      moving.push(animation)
    }
    this.moving = moving
    for (const [key, place] of before) {
      if (after.has(key) || place.node.isConnected) continue
      fadeOutCopy(place.node, list, {
        position: "absolute",
        margin: "0",
        left: `${place.left + list.scrollLeft}px`,
        top: `${place.top + list.scrollTop}px`,
        width: `${place.width}px`,
        height: `${place.height}px`,
      })
    }
  }

  override render() {
    return this.props.children
  }
}
