import { PopoverAnchor } from "@/components/ui/popover"

/**
 * Places a popover above the whole composer, not its button, so the message stays in view.
 * It goes after the popover's trigger: the last one to mount is the anchor.
 */
export function ComposerMenuAnchor() {
  return <PopoverAnchor aria-hidden className="pointer-events-none absolute inset-0 invisible" />
}
