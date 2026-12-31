import { readFileSync } from "node:fs"
import { COLOR_THEME_NAMES } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import {
  COLOR_THEME_TOKENS,
  COLOR_THEMES,
  type ColorThemeToken,
  colorTheme,
  DEFAULT_COLOR_THEME,
  parseColorTheme,
} from "@/lib/colorThemes"
import { contrast, luminance, parseColor } from "./contrast.ts"

const cssBlock = (css: string, selector: string): Record<string, string> => {
  const start = css.indexOf(`\n${selector} {`)
  const body = css.slice(start, css.indexOf("\n}", start))
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name!, value!.trim()]),
  )
}

describe("COLOR_THEMES", () => {
  it("gives each theme its own id and label", () => {
    expect(new Set(COLOR_THEMES.map((theme) => theme.id)).size).toBe(COLOR_THEMES.length)
    expect(new Set(COLOR_THEMES.map((theme) => theme.label)).size).toBe(COLOR_THEMES.length)
  })

  it("offers agents the same themes by the same names", () => {
    expect(Object.fromEntries(COLOR_THEMES.map((theme) => [theme.id, theme.label]))).toEqual(
      COLOR_THEME_NAMES,
    )
  })

  it("defines every token in both modes, with a hex theme color", () => {
    for (const theme of COLOR_THEMES) {
      for (const mode of [theme.light, theme.dark]) {
        expect(Object.keys(mode.tokens).sort()).toEqual([...COLOR_THEME_TOKENS].sort())
        expect(Object.values(mode.tokens).every((value) => value.trim() !== "")).toBe(true)
        expect(mode.themeColor).toMatch(/^#[0-9a-f]{6}$/)
      }
    }
  })

  it("keeps the default theme equal to the tokens of index.css", () => {
    const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8")
    const defaults = colorTheme(DEFAULT_COLOR_THEME)
    const pick = (block: Record<string, string>) =>
      Object.fromEntries(COLOR_THEME_TOKENS.map((token) => [token, block[token]]))
    expect(defaults.light.tokens).toEqual(pick(cssBlock(css, ":root")))
    expect(defaults.dark.tokens).toEqual(pick(cssBlock(css, ".dark")))
  })

  it("keeps the canvas an editor theme is known for", () => {
    expect(colorTheme("vscode").dark.themeColor).toBe("#1f1f1f")
    expect(colorTheme("dracula").dark.themeColor).toBe("#282a36")
    expect(colorTheme("monokai").dark.themeColor).toBe("#272822")
    expect(colorTheme("one").dark.themeColor).toBe("#282c34")
    expect(colorTheme("nord").dark.themeColor).toBe("#2e3440")
    expect(colorTheme("solarized").light.themeColor).toBe("#fdf6e3")
  })

  it("starts dark themes dark and light themes light, for the desktop title bar", () => {
    for (const theme of COLOR_THEMES) {
      expect(luminance(parseColor(theme.light.themeColor))).toBeGreaterThan(0.5)
      expect(luminance(parseColor(theme.dark.themeColor))).toBeLessThan(0.5)
    }
  })
})

const MODES = COLOR_THEMES.flatMap((theme) =>
  (["light", "dark"] as const).map((mode) => ({
    name: `${theme.id} ${mode}`,
    mode,
    color: (token: ColorThemeToken) => parseColor(theme[mode].tokens[token]),
  })),
)

describe.each(MODES)("the $name theme", ({ mode, color }) => {
  const contrasts = (
    texts: ReadonlyArray<ColorThemeToken>,
    surfaces: ReadonlyArray<ColorThemeToken>,
  ) =>
    texts.flatMap((text) =>
      surfaces.map((surface) => ({
        pair: `${text} on ${surface}`,
        ratio: contrast(color(text), color(surface)),
      })),
    )

  it("keeps text readable on every surface it sits on", () => {
    const pairs = [
      ...contrasts(
        ["foreground", "muted-foreground"],
        ["background", "card", "popover", "muted", "accent", "secondary", "selected"],
      ),
      ...contrasts(
        ["sidebar-foreground", "muted-foreground"],
        ["sidebar", "sidebar-accent", "sidebar-selected"],
      ),
      ...contrasts(
        [
          "file-ref",
          "success",
          "warning",
          "destructive",
          "paused",
          "git-modified",
          "git-added",
          "git-deleted",
          "git-renamed",
          "git-merged",
          "git-draft",
        ],
        ["background", "card", "sidebar", "muted"],
      ),
      ...contrasts(
        [
          "success",
          "warning",
          "destructive",
          "paused",
          "git-modified",
          "git-added",
          "git-deleted",
          "git-renamed",
          "git-merged",
          "git-draft",
        ],
        ["selected", "sidebar-selected"],
      ),
      ...contrasts(
        [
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
        ],
        ["background"],
      ),
      ...contrasts(["foreground", "muted-foreground", "file-ref"], ["bubble"]),
      ...contrasts(["primary-foreground"], ["primary"]),
      ...contrasts(["send-foreground"], ["send"]),
      ...contrasts(["brand-foreground"], ["brand"]),
    ]
    expect(pairs.filter(({ ratio }) => ratio < 4.5)).toEqual([])
  })

  it("gives each reasoning level its own fill, dark enough for the white knob", () => {
    const fills = (
      ["effort-low", "effort-medium", "effort-high", "effort-xhigh", "effort-max"] as const
    ).map(color)
    const white = parseColor("#ffffff")
    expect(fills.filter((fill) => contrast(white, fill) < 3)).toEqual([])
    expect(new Set(fills.map((fill) => JSON.stringify(fill))).size).toBe(fills.length)
  })

  it("steps from rest to hover to selected, away from the canvas", () => {
    const direction = mode === "light" ? -1 : 1
    for (const steps of [
      ["background", "muted", "accent", "selected"],
      ["sidebar", "sidebar-accent", "sidebar-selected"],
    ] as const) {
      const levels = steps.map((token) => direction * luminance(color(token)))
      expect(levels).toEqual([...levels].sort((a, b) => a - b))
      expect(new Set(levels).size).toBe(levels.length)
    }
  })
})

describe("parseColorTheme", () => {
  it("reads a stored theme and falls back to the default for anything else", () => {
    expect(parseColorTheme("dracula")).toBe("dracula")
    expect(DEFAULT_COLOR_THEME).toBe("default")
    expect(parseColorTheme(null)).toBe(DEFAULT_COLOR_THEME)
    expect(parseColorTheme("neon")).toBe(DEFAULT_COLOR_THEME)
  })

  it("moves a theme Humanity used to have to the editor theme its code came from", () => {
    expect(parseColorTheme("midnight")).toBe("night-owl")
    expect(parseColorTheme("plum")).toBe("rose-pine")
  })
})
