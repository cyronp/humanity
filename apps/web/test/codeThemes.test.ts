import type { ThemeRegistration } from "shiki"
import { bundledThemes } from "shiki/themes"
import { describe, expect, it } from "vitest"
import { syntaxColors, tuneTheme } from "@/lib/codeThemes"
import { COLOR_THEMES, type ColorThemeMode, colorTheme } from "@/lib/colorThemes"
import { contrast, over, parseColor, type Rgba } from "./contrast.ts"

const MODES = ["light", "dark"] as const
const HEX = /^#[0-9a-f]{6}$/i

const load = async (name: keyof typeof bundledThemes) => (await bundledThemes[name]()).default

const colorsOf = (theme: ThemeRegistration): ReadonlyArray<string> => [
  theme.fg ?? "",
  ...(theme.settings ?? []).flatMap(({ settings }) => settings.foreground ?? []),
]

const codeBackgrounds = ({ tokens }: ColorThemeMode): ReadonlyArray<Rgba> => {
  const page = parseColor(tokens.background)
  const changed = (["added", "deleted"] as const).map((kind) =>
    over(parseColor(tokens[`diff-${kind}-word`]), over(parseColor(tokens[`diff-${kind}`]), page)),
  )
  return [page, parseColor(tokens.card), parseColor(tokens.sidebar), ...changed]
}

const worst = (theme: ThemeRegistration, mode: ColorThemeMode): number =>
  Math.min(
    ...colorsOf(theme)
      .filter((color) => HEX.test(color))
      .flatMap((color) =>
        codeBackgrounds(mode).map((background) => contrast(parseColor(color), background)),
      ),
  )

describe("code in a theme's own colors", () => {
  it.each(COLOR_THEMES.flatMap(({ id }) => MODES.map((mode) => ({ id, mode }))))(
    "reads on every surface, changed words included: $id $mode",
    async ({ id, mode }) => {
      const surface = colorTheme(id)[mode]
      const tuned = tuneTheme(await load(surface.code.theme), "tuned", surface.code)
      expect(tuned.type).toBe(mode)
      expect(worst(tuned, surface)).toBeGreaterThanOrEqual(4.5)
    },
  )
})

describe("a theme that already reads", () => {
  it("keeps its own colors", async () => {
    const { light, dark } = colorTheme("github")
    for (const mode of [light, dark]) {
      const theme = await load(mode.code.theme)
      const { keyword, string } = syntaxColors(tuneTheme(theme, "tuned", mode.code))
      const own = syntaxColors({ ...theme, settings: theme.tokenColors ?? [] })
      expect({ keyword, string }).toEqual({ keyword: own.keyword, string: own.string })
    }
  })
})

describe("syntaxColors", () => {
  it("gives the editor the colors the theme gives those scopes", async () => {
    const surface = colorTheme("dracula").dark
    const colors = syntaxColors(tuneTheme(await load("dracula"), "tuned", surface.code))
    expect(colors).toMatchObject({ string: "#F1FA8C", function: "#50FA7B" })
    expect(colors.comment).not.toBe("#6272A4")
  })
})
