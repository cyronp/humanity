export const COMPOSER_MENU_GAP = 6

export const COMPOSER_MENU_PADDING = { top: 56, right: 8, bottom: 8, left: 8 } as const

const composerOf = (inside: Element | null): Element | null =>
  inside?.closest("[data-slot=input-group], .tray") ?? inside

/** Places a menu above the composer, for one that can only be placed from its button. */
export const gapAboveComposer = (trigger: HTMLElement | null): number => {
  const composer = composerOf(trigger)
  return trigger === null || composer === null
    ? COMPOSER_MENU_GAP
    : trigger.getBoundingClientRect().top - composer.getBoundingClientRect().top + COMPOSER_MENU_GAP
}

export const menuSideForRect = (
  rect: Pick<DOMRectReadOnly, "top" | "bottom">,
  viewportHeight: number,
  needed: number,
): "top" | "bottom" => {
  const above = rect.top - COMPOSER_MENU_PADDING.top - COMPOSER_MENU_GAP
  const below = viewportHeight - rect.bottom - COMPOSER_MENU_PADDING.bottom - COMPOSER_MENU_GAP
  return above < needed && below > above ? "bottom" : "top"
}

export const composerMenuSide = (trigger: HTMLElement | null, needed: number): "top" | "bottom" => {
  const composer = composerOf(trigger)
  if (composer === null) return "top"
  return menuSideForRect(composer.getBoundingClientRect(), window.innerHeight, needed)
}
