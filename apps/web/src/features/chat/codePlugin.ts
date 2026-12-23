import type { BundledLanguage } from "shiki"
import type { CodeHighlighterPlugin, HighlightResult } from "streamdown"
import { colorTheme } from "@/lib/colorThemes"
import { highlight } from "@/lib/highlighter"
import { currentColorTheme } from "@/lib/theme"

const MAX_CACHED = 200
const cache = new Map<string, HighlightResult>()

const remember = (key: string, result: HighlightResult) => {
  if (cache.size >= MAX_CACHED) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, result)
}

export const shikiCodePlugin: CodeHighlighterPlugin = {
  name: "shiki",
  type: "code-highlighter",
  getSupportedLanguages: () => [],
  getThemes: () => {
    const { light, dark } = colorTheme(currentColorTheme())
    return [light.code.theme, dark.code.theme]
  },
  supportsLanguage: () => true,
  highlight: ({ code, language, isIncomplete }, callback) => {
    const key = `${currentColorTheme()}\u0000${language}\u0000${code}`
    const cached = cache.get(key)
    if (cached !== undefined) return cached

    highlight(code, language as BundledLanguage)
      .catch(() => highlight(code, "text" as BundledLanguage))
      .then(
        (lines) => {
          const result: HighlightResult = {
            tokens: lines.map((line) =>
              line.map((token) => ({
                content: token.content,
                htmlStyle: {
                  color: token.style["--shiki-light"] ?? "inherit",
                  "--shiki-dark": token.style["--shiki-dark"] ?? "inherit",
                },
              })),
            ),
          }
          if (!isIncomplete) remember(key, result)
          callback?.(result)
        },
        () => {},
      )
    return null
  },
}
