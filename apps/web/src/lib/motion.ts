export const prefersReducedMotion = (): boolean =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches

export const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)"
export const FAST_MS = 100
export const BASE_MS = 150
export const SLOW_MS = 200

export const finishMotion = (element: Element): void => {
  for (const animation of element.getAnimations({ subtree: true })) {
    if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish()
  }
}

export const fadeIn = (event: { readonly currentTarget: HTMLElement }): void => {
  if (prefersReducedMotion()) return
  event.currentTarget.animate({ opacity: [0, 1] }, { duration: SLOW_MS, easing: EASE_OUT })
}

export const fadeOutCopy = (
  node: HTMLElement,
  host: HTMLElement,
  style: Partial<CSSStyleDeclaration>,
  duration = BASE_MS,
): void => {
  const copy = node.cloneNode(true) as HTMLElement
  copy.dataset["ghost"] = ""
  copy.setAttribute("aria-hidden", "true")
  copy.inert = true
  for (const each of [copy, ...copy.querySelectorAll("[id]")]) each.removeAttribute("id")
  Object.assign(copy.style, { pointerEvents: "none", ...style })
  host.append(copy)
  for (const animation of copy.getAnimations({ subtree: true })) animation.cancel()
  const leaving = copy.animate(
    { opacity: [1, 0], scale: [1, 0.97] },
    { duration, easing: EASE_OUT, fill: "forwards" },
  )
  leaving.onfinish = () => copy.remove()
  leaving.oncancel = () => copy.remove()
}

const GLIDE_SCREENS = 1.5

export const isNear = (away: number, screen: number): boolean =>
  Math.abs(away) <= screen * GLIDE_SCREENS

export const glideBehavior = (away: number, screen: number): "smooth" | "instant" =>
  isNear(away, screen) && !prefersReducedMotion() ? "smooth" : "instant"

export const glideToItem = (viewport: HTMLElement | null, itemId: string): "smooth" | "instant" => {
  const item = viewport?.querySelector(`[data-message-id="${CSS.escape(itemId)}"]`)
  if (viewport === null || item == null) return "instant"
  const away = item.getBoundingClientRect().top - viewport.getBoundingClientRect().top
  return glideBehavior(away, viewport.clientHeight)
}

const scrollParentOf = (element: Element): Element => {
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    if (parent.scrollHeight <= parent.clientHeight) continue
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent
  }
  return document.documentElement
}

export const glideIntoView = (
  element: Element,
  block: ScrollLogicalPosition,
  inline?: ScrollLogicalPosition,
): void => {
  const pane = scrollParentOf(element)
  const away = element.getBoundingClientRect().top - pane.getBoundingClientRect().top
  element.scrollIntoView({
    block,
    ...(inline === undefined ? {} : { inline }),
    behavior: glideBehavior(away, pane.clientHeight),
  })
}
