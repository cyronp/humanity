import { Schema } from "effect"

export const ColorScheme = Schema.Literals(["light", "dark", "system"])
export type ColorScheme = typeof ColorScheme.Type

export const COLOR_THEME_NAMES = {
  default: "Default",
  slate: "Slate",
  paper: "Paper",
  vscode: "VS Code",
  github: "GitHub",
  one: "One",
  dracula: "Dracula",
  monokai: "Monokai",
  catppuccin: "Catppuccin",
  "tokyo-night": "Tokyo Night",
  "night-owl": "Night Owl",
  nord: "Nord",
  gruvbox: "Gruvbox",
  solarized: "Solarized",
  "rose-pine": "Rosé Pine",
  everforest: "Everforest",
  ayu: "Ayu",
  kanagawa: "Kanagawa",
  vitesse: "Vitesse",
  min: "Min",
} as const
export type ColorThemeName = keyof typeof COLOR_THEME_NAMES

export const COLOR_THEME_IDS = Object.keys(COLOR_THEME_NAMES) as ReadonlyArray<ColorThemeName>

const isColorThemeName = (id: string): id is ColorThemeName => Object.hasOwn(COLOR_THEME_NAMES, id)

export const colorThemeName = (id: string): string =>
  isColorThemeName(id) ? COLOR_THEME_NAMES[id] : id

export const ThemeChange = Schema.Struct({
  scheme: Schema.NullOr(ColorScheme),
  theme: Schema.NullOr(Schema.String.check(Schema.makeFilter(isColorThemeName))),
})
export type ThemeChange = typeof ThemeChange.Type
