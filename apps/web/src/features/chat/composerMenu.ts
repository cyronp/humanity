export const COMPOSER_MENU_GAP = 6

const composerOf = (inside: Element | null): Element | null =>
  inside?.closest("[data-slot=input-group], .tray") ?? inside

/** Places a menu above the composer, for one that can only be placed from its button. */
export const gapAboveComposer = (trigger: HTMLElement | null): number => {
  const composer = composerOf(trigger)
  return trigger === null || composer === null
    ? COMPOSER_MENU_GAP
    : trigger.getBoundingClientRect().top - composer.getBoundingClientRect().top + COMPOSER_MENU_GAP
}
