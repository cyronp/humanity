import type { ThemeRegistration } from "shiki"
import type { CodeSurface } from "./colorThemes.ts"
import {
  blend,
  hexToRgb,
  type Oklch,
  oklchToHex,
  readableOn,
  type Rgb,
  rgbToOklch,
} from "./oklch.ts"

const CODE_CONTRAST = 4.5
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const GREY = 0.05
const PALE = 0.84
const DAYLIGHT = 0.52

const opaque = (color: string, page: Rgb): Rgb =>
  color.length === 9
    ? blend(hexToRgb(color), parseInt(color.slice(7), 16) / 255, page)
    : hexToRgb(color)

const forDaylight = (color: Oklch, ink: Oklch): Oklch =>
  color.c < GREY && color.l > PALE ? ink : { ...color, l: Math.min(color.l, DAYLIGHT) }

export const tuneTheme = (
  theme: ThemeRegistration,
  name: string,
  { mode, ink, backgrounds }: CodeSurface,
): ThemeRegistration => {
  const [page] = backgrounds
  const madeForDark = mode === "light" && theme.type === "dark"
  const tune = (color: string): string => {
    if (page === undefined || !HEX.test(color)) return color
    const own = rgbToOklch(opaque(color, page))
    const start = madeForDark ? forDaylight(own, ink) : own
    const tuned = readableOn(start, backgrounds, CODE_CONTRAST)
    return tuned === own ? color : oklchToHex(tuned)
  }
  const foreground = tune(theme.colors?.["editor.foreground"] ?? theme.fg ?? oklchToHex(ink))
  return {
    name,
    type: mode,
    fg: foreground,
    bg: page === undefined ? "" : oklchToHex(rgbToOklch(page)),
    settings: (theme.settings ?? theme.tokenColors ?? []).map((rule) => {
      const { foreground: color, fontStyle } = rule.settings
      return {
        ...rule,
        settings: {
          ...(fontStyle === undefined ? {} : { fontStyle }),
          ...(color === undefined ? {} : { foreground: tune(color) }),
        },
      }
    }),
  }
}

const SYNTAX_SCOPES = {
  keyword: ["keyword.control", "keyword"],
  string: ["string.quoted.double", "string"],
  constant: ["constant.numeric", "constant"],
  comment: ["comment.line", "comment"],
  function: ["entity.name.function", "support.function"],
  type: ["entity.name.type.class", "entity.name.type", "entity.name.class", "support.type"],
  property: ["support.variable.property", "support.type.property-name.json"],
  tag: ["entity.name.tag"],
  variable: ["variable.other.readwrite"],
  invalid: ["invalid.illegal", "invalid"],
} as const

export type SyntaxRole = keyof typeof SYNTAX_SCOPES

const ruleColor = (theme: ThemeRegistration, scope: string): string | undefined => {
  let best = { length: 0, color: undefined as string | undefined }
  for (const rule of theme.settings ?? []) {
    const { foreground } = rule.settings
    if (foreground === undefined || rule.scope === undefined) continue
    const selectors = [rule.scope].flat().flatMap((value) => value.split(","))
    for (const selector of selectors.map((value) => value.trim())) {
      const matches = scope === selector || scope.startsWith(`${selector}.`)
      if (matches && selector.length >= best.length)
        best = { length: selector.length, color: foreground }
    }
  }
  return best.color
}

export const syntaxColors = (theme: ThemeRegistration): Readonly<Record<SyntaxRole, string>> => {
  const colorOf = (scopes: ReadonlyArray<string>) =>
    scopes
      .map((scope) => ruleColor(theme, scope))
      .find((color) => color !== undefined && color !== theme.fg) ??
    theme.fg ??
    "currentColor"
  return Object.fromEntries(
    Object.entries(SYNTAX_SCOPES).map(([role, scopes]) => [role, colorOf(scopes)]),
  ) as Record<SyntaxRole, string>
}
