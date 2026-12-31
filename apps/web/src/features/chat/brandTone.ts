import type { BrandIcon } from "./brandIcons.ts"

export const toneClass: Readonly<Record<BrandIcon["tone"], string>> = {
  brand: "text-(--brand-icon)",
  mono: "",
  lighten: "text-(--brand-icon) dark:text-[color-mix(in_oklab,var(--brand-icon),white_40%)]",
  darken: "text-[color-mix(in_oklab,var(--brand-icon),black_30%)] dark:text-(--brand-icon)",
}
