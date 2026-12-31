import type { BundledTheme } from "shiki/themes"
import {
  blend,
  contrastRatio,
  fitGamut,
  type Oklch,
  oklchCss,
  oklchToHex,
  oklchToRgb,
  readableOn,
  type Rgb,
  rgbToOklch,
} from "./oklch.ts"
import {
  type Hues,
  type ModeRecipe,
  type Surface,
  SURFACES,
  THEME_RECIPES,
  type ThemeRecipe,
} from "./themeRecipes.ts"

const COLORS = [
  "chat",
  "bubble",
  "foreground",
  "card-foreground",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "send",
  "send-foreground",
  "secondary-foreground",
  "muted-foreground",
  "accent-foreground",
  "destructive",
  "ring",
  "claude",
  "git-modified",
  "git-added",
  "git-deleted",
  "git-renamed",
  "git-merged",
  "git-draft",
  "brand",
  "brand-foreground",
  "brand-mark",
  "file-ref",
  "success",
  "warning",
  "warning-foreground",
  "info",
  "paused",
  "effort-low",
  "effort-medium",
  "effort-high",
  "effort-xhigh",
  "effort-max",
  "sidebar-foreground",
  "sidebar-primary",
  "sidebar-primary-foreground",
  "sidebar-accent-foreground",
  "sidebar-ring",
  "ansi-black",
  "ansi-red",
  "ansi-green",
  "ansi-yellow",
  "ansi-blue",
  "ansi-magenta",
  "ansi-cyan",
  "ansi-white",
  "ansi-bright-black",
  "ansi-bright-red",
  "ansi-bright-green",
  "ansi-bright-yellow",
  "ansi-bright-blue",
  "ansi-bright-magenta",
  "ansi-bright-cyan",
  "ansi-bright-white",
] as const

const LAYERS = [
  "border",
  "input",
  "sidebar-border",
  "diff-added",
  "diff-added-word",
  "diff-deleted",
  "diff-deleted-word",
] as const

export const COLOR_THEME_TOKENS = [...SURFACES, ...COLORS, ...LAYERS] as const

export type ColorThemeToken = (typeof COLOR_THEME_TOKENS)[number]

type ColorThemeTokens = Readonly<Record<ColorThemeToken, string>>

type Mode = "light" | "dark"

export interface CodeSurface {
  readonly mode: Mode
  readonly theme: BundledTheme
  readonly ink: Oklch
  readonly backgrounds: ReadonlyArray<Rgb>
}

export interface ColorThemeMode {
  readonly themeColor: string
  readonly tokens: ColorThemeTokens
  readonly code: CodeSurface
}

interface Layer {
  readonly color: Oklch
  readonly alpha: number
}

interface Palette {
  readonly surfaces: Readonly<Record<Surface, Oklch>>
  readonly colors: Readonly<Record<(typeof COLORS)[number], Oklch>>
  readonly layers: Readonly<Record<(typeof LAYERS)[number], Layer>>
}

const TEXT_CONTRAST = 4.5
const CONTROL_CONTRAST = 3
const DARK_REFERENCE = 0.182
const BUBBLE_TINT = 0.08
const GREY_CHROMA = 0.05
const PAPER_CHROMA = 0.02
const DEEP_BLUE: Oklch = { l: 0.27, c: 0.12, h: 264 }
const GREENEST = { from: 135, to: 165 }

const lch = (l: number, c: number, h: number): Oklch => ({ l, c: l >= 1 ? 0 : c, h })
const layer = (color: Oklch, alpha: number): Layer => ({ color, alpha })

const WHITE = lch(1, 0, 0)

const HUES: Readonly<Record<Mode, Hues>> = {
  light: {
    red: lch(0.507, 0.2, 27),
    orange: lch(0.5, 0.133, 52),
    yellow: lch(0.51, 0.11, 80),
    green: lch(0.47, 0.14, 150),
    cyan: lch(0.475, 0.085, 185),
    blue: lch(0.483, 0.12, 240),
    purple: lch(0.515, 0.22, 297),
  },
  dark: {
    red: lch(0.737, 0.17, 22),
    orange: lch(0.78, 0.14, 60),
    yellow: lch(0.837, 0.16, 84),
    green: lch(0.8, 0.17, 152),
    cyan: lch(0.785, 0.13, 182),
    blue: lch(0.754, 0.14, 240),
    purple: lch(0.722, 0.17, 299),
  },
}

const mapHues = (hues: Hues, map: (color: Oklch) => Oklch): Hues => ({
  red: map(hues.red),
  orange: map(hues.orange),
  yellow: map(hues.yellow),
  green: map(hues.green),
  cyan: map(hues.cyan),
  blue: map(hues.blue),
  purple: map(hues.purple),
})

const luminanceStep = (canvas: number, reference: number, step: number): number => {
  const change = ((reference + step) ** 3 + 0.05) / (reference ** 3 + 0.05)
  return Math.cbrt(Math.max(0, change * (canvas ** 3 + 0.05) - 0.05))
}

const filled = (fill: Oklch, mode: Mode): readonly [fill: Oklch, text: Oklch] => {
  const white = contrastRatio(oklchToRgb(WHITE), oklchToRgb(fill))
  if (white > TEXT_CONTRAST) return [fill, WHITE]
  if (mode === "light" && white >= CONTROL_CONTRAST)
    return [readableOn(fill, [oklchToRgb(WHITE)], TEXT_CONTRAST), WHITE]
  return [fill, lch(0.17, Math.min(0.03, fill.c), fill.h)]
}

const bubbleOf = (recipe: ModeRecipe, mode: Mode, primary: Oklch): Oklch => {
  const { canvas, tint, contrast = 1, hue = canvas.h } = recipe
  const l =
    mode === "light"
      ? luminanceStep(canvas.l, 1, -0.045 * contrast)
      : luminanceStep(canvas.l, DARK_REFERENCE, 0.083 * contrast)
  const base = lch(l, tint * 0.65, hue)
  const paper = mode === "light" && canvas.c > PAPER_CHROMA
  if (primary.c < GREY_CHROMA || paper) return base
  const tinted = rgbToOklch(blend(oklchToRgb(primary), BUBBLE_TINT, oklchToRgb(base)))
  return { ...tinted, l }
}

const surfacesOf = (recipe: ModeRecipe, mode: Mode): Palette["surfaces"] => {
  const { canvas, tint, contrast = 1, hue = canvas.h } = recipe
  const tone = (l: number, chroma: number) => lch(l, tint * chroma, hue)
  if (mode === "light") {
    const below = (step: number, chroma: number) =>
      tone(luminanceStep(canvas.l, 1, -step * contrast), chroma)
    const sheet = lch((1 + canvas.l) / 2, canvas.c / 2, canvas.h)
    return {
      background: canvas,
      card: sheet,
      popover: sheet,
      secondary: below(0.065, 0.65),
      muted: below(0.035, 0.65),
      accent: below(0.052, 0.65),
      selected: below(0.082, 0.7),
      sidebar: below(0.03, 0.5),
      "sidebar-accent": below(0.056, 0.75),
      "sidebar-selected": below(0.088, 0.85),
    }
  }
  const above = (step: number, chroma: number) =>
    tone(luminanceStep(canvas.l, DARK_REFERENCE, step * contrast), chroma)
  return {
    background: canvas,
    card: above(0.036, 0.7),
    popover: above(0.052, 0.7),
    secondary: above(0.106, 0.8),
    muted: above(0.08, 0.8),
    accent: above(0.106, 0.8),
    selected: above(0.142, 0.85),
    sidebar: tone(Math.max(0, canvas.l - 0.035), 0.6),
    "sidebar-accent": above(0.022, 0.8),
    "sidebar-selected": above(0.076, 0.85),
  }
}

const layersOf = (recipe: ModeRecipe, mode: Mode, hues: Hues): Palette["layers"] => {
  const { canvas, tint, hue = canvas.h } = recipe
  const { green, red } = hues
  const added = { ...green, h: Math.min(GREENEST.to, Math.max(GREENEST.from, green.h)) }
  const change = (l: number, color: Oklch, chroma: number, alpha: number) =>
    layer(fitGamut(lch(l, chroma, color.h)), alpha)
  if (mode === "light") {
    const line = (step: number, chroma: number) =>
      layer(lch(luminanceStep(canvas.l, 1, -step), tint * chroma, hue), 1)
    return {
      border: line(0.075, 0.8),
      input: line(0.1, 0.85),
      "sidebar-border": line(0.075, 0.8),
      "diff-added": change(0.86, added, 0.17, 0.17),
      "diff-added-word": change(0.86, added, 0.18, 0.16),
      "diff-deleted": change(0.8, red, 0.13, 0.12),
      "diff-deleted-word": change(0.8, red, 0.14, 0.09),
    }
  }
  const line = (alpha: number) => layer(lch(0.99, tint * 0.5, hue), alpha)
  return {
    border: line(0.09),
    input: line(0.13),
    "sidebar-border": line(0.075),
    "diff-added": change(0.55, added, 0.15, 0.2),
    "diff-added-word": change(0.5, added, 0.15, 0.2),
    "diff-deleted": change(0.55, red, 0.18, 0.2),
    "diff-deleted-word": change(0.5, red, 0.18, 0.3),
  }
}

const paletteOf = (theme: ThemeRecipe, mode: Mode): Palette => {
  const recipe = theme[mode]
  const { canvas, tint, accent, hue = canvas.h } = recipe
  const dark = mode === "dark"
  const tone = (l: number, chroma: number) => lch(l, tint * chroma, hue)
  const surfaces = { ...surfacesOf(recipe, mode), ...recipe.surfaces }
  const rows = SURFACES.map((name) => oklchToRgb(surfaces[name]))
  const pages = (["background", "card", "sidebar", "muted"] as const).map((name) =>
    oklchToRgb(surfaces[name]),
  )
  const page = [oklchToRgb(surfaces.background)]
  const onRows = (color: Oklch) => readableOn(color, rows, TEXT_CONTRAST)
  const onPage = (color: Oklch) => readableOn(color, page, TEXT_CONTRAST)
  const underWhite = (color: Oklch) => readableOn(color, [oklchToRgb(WHITE)], CONTROL_CONTRAST)

  const raw = recipe.hues ?? HUES[mode]
  const fills = recipe.hues ?? HUES.dark
  const hues = mapHues(raw, onRows)
  const ink = onRows(recipe.ink ?? (dark ? tone(0.946, 0.25) : tone(0.205, 0.95)))
  const quiet = onRows(recipe.quiet ?? (dark ? tone(0.715, 1.1) : tone(0.49, 1.3)))
  const mark = readableOn(recipe.mark ?? accent, page, CONTROL_CONTRAST)
  const quietRing = tone(0.65, 1.2)
  const [brand, onBrand] = filled(accent, mode)
  const [send, onSend] = filled(recipe.send ?? accent, mode)
  const inked = theme.primary === "ink"
  const primary = inked ? ink : brand
  const onPrimary = inked ? (dark ? lch(0.145, 0, 0) : WHITE) : onBrand
  const bubble = bubbleOf(recipe, mode, primary)
  const link = readableOn(recipe.link ?? accent, [...pages, oklchToRgb(bubble)], TEXT_CONTRAST)
  const ring = inked ? quietRing : readableOn({ ...mark, c: mark.c * 0.6 }, page, CONTROL_CONTRAST)

  const bright = (color: Oklch) =>
    onPage(fitGamut({ ...color, l: color.l + (dark ? 0.05 : -0.05) }))
  const normal = {
    red: onPage(raw.red),
    green: onPage(raw.green),
    yellow: onPage(raw.yellow),
    blue: onPage(recipe.ansiBlue ?? raw.blue),
    magenta: onPage(recipe.ansiMagenta ?? raw.purple),
    cyan: onPage(raw.cyan),
  }

  return {
    surfaces,
    layers: layersOf(recipe, mode, raw),
    colors: {
      chat: surfaces.background,
      bubble,
      foreground: ink,
      "card-foreground": ink,
      "popover-foreground": ink,
      primary,
      "primary-foreground": onPrimary,
      send,
      "send-foreground": onSend,
      "secondary-foreground": ink,
      "muted-foreground": quiet,
      "accent-foreground": ink,
      destructive: hues.red,
      ring,
      claude: dark ? lch(0.72, 0.13, 40) : lch(0.65, 0.14, 40),
      "git-modified": onRows({ ...raw.yellow, c: raw.yellow.c * 0.6 }),
      "git-added": hues.green,
      "git-deleted": hues.red,
      "git-renamed": hues.cyan,
      "git-merged": hues.purple,
      "git-draft": hues.blue,
      brand,
      "brand-foreground": onBrand,
      "brand-mark": mark,
      "file-ref": link,
      success: hues.green,
      warning: dark ? hues.yellow : hues.orange,
      "warning-foreground": dark ? lch(0.16, 0.02, 70) : WHITE,
      info: link,
      paused: hues.purple,
      "effort-low": underWhite(fills.green),
      "effort-medium": underWhite(fills.blue),
      "effort-high": underWhite(fills.purple),
      "effort-xhigh": underWhite(fills.orange),
      "effort-max": DEEP_BLUE,
      "sidebar-foreground": ink,
      "sidebar-primary": primary,
      "sidebar-primary-foreground": onPrimary,
      "sidebar-accent-foreground": ink,
      "sidebar-ring": quietRing,
      "ansi-black": dark ? surfaces.selected : ink,
      "ansi-red": normal.red,
      "ansi-green": normal.green,
      "ansi-yellow": normal.yellow,
      "ansi-blue": normal.blue,
      "ansi-magenta": normal.magenta,
      "ansi-cyan": normal.cyan,
      "ansi-white": dark ? tone(0.86, 0.5) : quiet,
      "ansi-bright-black": onPage(dark ? tone(0.6, 1.1) : tone(0.56, 1.3)),
      "ansi-bright-red": bright(normal.red),
      "ansi-bright-green": bright(normal.green),
      "ansi-bright-yellow": bright(normal.yellow),
      "ansi-bright-blue": bright(normal.blue),
      "ansi-bright-magenta": bright(normal.magenta),
      "ansi-bright-cyan": bright(normal.cyan),
      "ansi-bright-white": dark ? tone(0.97, 0.2) : ink,
    },
  }
}

const codeSurface = (
  { surfaces, colors, layers }: Palette,
  mode: Mode,
  theme: BundledTheme,
): CodeSurface => {
  const page = oklchToRgb(surfaces.background)
  const changed = (kind: "added" | "deleted"): Rgb => {
    const row = layers[`diff-${kind}`]
    const word = layers[`diff-${kind}-word`]
    return blend(oklchToRgb(word.color), word.alpha, blend(oklchToRgb(row.color), row.alpha, page))
  }
  return {
    mode,
    theme,
    ink: colors.foreground,
    backgrounds: [
      page,
      oklchToRgb(surfaces.card),
      oklchToRgb(surfaces.sidebar),
      changed("added"),
      changed("deleted"),
    ],
  }
}

const modeOf = (theme: ThemeRecipe, mode: Mode): ColorThemeMode => {
  const palette = paletteOf(theme, mode)
  const css = (token: ColorThemeToken): string => {
    const { surfaces, colors, layers } = palette
    if (token in surfaces) return oklchCss(surfaces[token as keyof typeof surfaces])
    if (token in colors) return oklchCss(colors[token as keyof typeof colors])
    const { color, alpha } = layers[token as keyof typeof layers]
    return oklchCss(color, alpha === 1 ? undefined : alpha)
  }
  return {
    themeColor: oklchToHex(palette.surfaces.background),
    tokens: Object.fromEntries(
      COLOR_THEME_TOKENS.map((token) => [token, css(token)]),
    ) as ColorThemeTokens,
    code: codeSurface(palette, mode, theme[mode].code),
  }
}

export type ColorThemeId = (typeof THEME_RECIPES)[number]["id"]

export interface ColorTheme {
  readonly id: ColorThemeId
  readonly label: string
  readonly description: string
  readonly light: ColorThemeMode
  readonly dark: ColorThemeMode
}

const once = <Value>(make: () => Value): (() => Value) => {
  let made: { readonly value: Value } | undefined
  return () => (made ??= { value: make() }).value
}

const themeOf = (recipe: ThemeRecipe & { readonly id: ColorThemeId }): ColorTheme => {
  const light = once(() => modeOf(recipe, "light"))
  const dark = once(() => modeOf(recipe, "dark"))
  return {
    id: recipe.id,
    label: recipe.label,
    description: recipe.description,
    get light() {
      return light()
    },
    get dark() {
      return dark()
    },
  }
}

const [DEFAULT_RECIPE, ...OTHER_RECIPES] = THEME_RECIPES

const DEFAULT_THEME = themeOf(DEFAULT_RECIPE)

export const COLOR_THEMES: ReadonlyArray<ColorTheme> = [
  DEFAULT_THEME,
  ...OTHER_RECIPES.map(themeOf),
]

export const DEFAULT_COLOR_THEME: ColorThemeId = DEFAULT_RECIPE.id

const FORMER_THEMES: Readonly<Record<string, ColorThemeId>> = {
  graphite: "one",
  midnight: "night-owl",
  evergreen: "everforest",
  ember: "ayu",
  plum: "rose-pine",
  obsidian: "vitesse",
}

export const parseColorTheme = (value: string | null | undefined): ColorThemeId => {
  const id = FORMER_THEMES[value ?? ""] ?? value
  return COLOR_THEMES.find((theme) => theme.id === id)?.id ?? DEFAULT_COLOR_THEME
}

export const colorTheme = (id: ColorThemeId): ColorTheme =>
  COLOR_THEMES.find((theme) => theme.id === id) ?? DEFAULT_THEME
