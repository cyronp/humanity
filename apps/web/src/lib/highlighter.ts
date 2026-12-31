import { useEffect, useState } from "react"
import type { BundledLanguage, HighlighterCore, ThemeRegistration } from "shiki"
import type { bundledLanguages } from "shiki/langs"
import type { bundledThemes } from "shiki/themes"
import { syntaxColors, type SyntaxRole, tuneTheme } from "@/lib/codeThemes"
import { type CodeSurface, colorTheme } from "@/lib/colorThemes"
import { currentColorTheme, useColorTheme, useResolvedTheme } from "@/lib/theme"

export interface CodeToken {
  readonly content: string
  readonly style: Record<string, string>
}

const EXTENSION_LANGUAGES: Record<string, BundledLanguage> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  json: "json",
  jsonc: "jsonc",
  md: "markdown",
  mdx: "mdx",
  css: "css",
  scss: "scss",
  html: "html",
  vue: "vue",
  svelte: "svelte",
  py: "python",
  rs: "rust",
  go: "go",
  java: "java",
  kt: "kotlin",
  rb: "ruby",
  php: "php",
  cs: "csharp",
  c: "c",
  h: "c",
  cpp: "cpp",
  hpp: "cpp",
  swift: "swift",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  ps1: "powershell",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  sql: "sql",
  xml: "xml",
  svg: "xml",
  graphql: "graphql",
  dockerfile: "docker",
  ipynb: "json",
}

export const languageForPath = (filePath: string): BundledLanguage | undefined => {
  const name = filePath.split(/[\\/]/).pop()?.toLowerCase() ?? ""
  if (name === "dockerfile") return "docker"
  const extension = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : ""
  return EXTENSION_LANGUAGES[extension]
}

export const MAX_HIGHLIGHT_LENGTH = 100_000

export class CodeTooLongToHighlight extends Error {}

const PLAIN_LANGUAGES: ReadonlySet<string> = new Set(["text", "txt", "plain", "plaintext"])

interface Shiki {
  readonly highlighter: HighlighterCore
  readonly languages: typeof bundledLanguages
  readonly themes: typeof bundledThemes
}

let shikiPromise: Promise<Shiki> | undefined

const getShiki = (): Promise<Shiki> =>
  (shikiPromise ??= Promise.all([
    import("shiki/core"),
    import("shiki/engine/javascript"),
    import("shiki/langs"),
    import("shiki/themes"),
  ]).then(
    async ([
      { createHighlighterCore },
      { createJavaScriptRegexEngine },
      { bundledLanguages: languages },
      { bundledThemes },
    ]) => ({
      highlighter: await createHighlighterCore({
        themes: [],
        langs: [],
        engine: createJavaScriptRegexEngine({ forgiving: true }),
      }),
      languages,
      themes: bundledThemes,
    }),
  ))

const tunedThemes = new Map<string, Promise<ThemeRegistration>>()

const loadTuned = async ({ highlighter, themes }: Shiki, key: string, surface: CodeSurface) => {
  const name = `${key}-${surface.mode}`
  let tuned = tunedThemes.get(name)
  if (tuned === undefined) {
    tuned = themes[surface.theme]().then((module) => tuneTheme(module.default, name, surface))
    tunedThemes.set(name, tuned)
    tuned.catch(() => tunedThemes.delete(name))
  }
  const theme = await tuned
  if (!highlighter.getLoadedThemes().includes(name)) await highlighter.loadTheme(theme)
  return theme
}

const MAX_HIGHLIGHT_CACHE = 300
const highlightCache = new Map<string, Array<Array<CodeToken>>>()
const syntaxColorsCache = new Map<string, SyntaxColors>()

const rememberHighlight = (cacheKey: string, value: Array<Array<CodeToken>>) => {
  if (highlightCache.size >= MAX_HIGHLIGHT_CACHE) {
    const oldest = highlightCache.keys().next().value
    if (oldest !== undefined) highlightCache.delete(oldest)
  }
  highlightCache.set(cacheKey, value)
}

export const highlight = async (
  code: string,
  language: BundledLanguage,
): Promise<Array<Array<CodeToken>>> => {
  if (code.length > MAX_HIGHLIGHT_LENGTH) throw new CodeTooLongToHighlight()
  const key = currentColorTheme()
  const cacheKey = `${key}\u0000${language}\u0000${code}`
  const cached = highlightCache.get(cacheKey)
  if (cached !== undefined) {
    highlightCache.delete(cacheKey)
    highlightCache.set(cacheKey, cached)
    return cached
  }
  const { light, dark } = colorTheme(key)
  const shiki = await getShiki()
  const { highlighter, languages } = shiki
  await Promise.all([loadTuned(shiki, key, light.code), loadTuned(shiki, key, dark.code)])
  if (!PLAIN_LANGUAGES.has(language) && !highlighter.getLoadedLanguages().includes(language)) {
    const grammar = languages[language]
    if (grammar === undefined) throw new Error(`Shiki has no grammar for ${language}`)
    await highlighter.loadLanguage(grammar)
  }
  const { tokens } = highlighter.codeToTokens(code, {
    lang: language,
    themes: { light: `${key}-light`, dark: `${key}-dark` },
    defaultColor: false,
  })
  const result = tokens.map((line) =>
    line.map((token) => ({ content: token.content, style: token.htmlStyle ?? {} })),
  )
  rememberHighlight(cacheKey, result)
  return result
}

export type SyntaxColors = Readonly<Record<SyntaxRole, string>>

export const useSyntaxColors = (): SyntaxColors | undefined => {
  const mode = useResolvedTheme()
  const [key] = useColorTheme()
  const cacheKey = `${key}:${mode}`
  const syncCached = syntaxColorsCache.get(cacheKey)
  const [loaded, setLoaded] = useState<{ readonly key: string; readonly value: SyntaxColors }>()

  useEffect(() => {
    if (syncCached !== undefined) return
    let cancelled = false
    const surface = colorTheme(key)[mode].code
    getShiki()
      .then((shiki) => loadTuned(shiki, key, surface))
      .then(
        (theme) => {
          const computed = syntaxColors(theme)
          syntaxColorsCache.set(cacheKey, computed)
          if (!cancelled) setLoaded({ key: cacheKey, value: computed })
        },
        () => {},
      )
    return () => {
      cancelled = true
    }
  }, [cacheKey, key, mode, syncCached])

  return syncCached ?? (loaded?.key === cacheKey ? loaded.value : undefined)
}

export const useHighlightedLines = (
  lines: ReadonlyArray<string>,
  language: BundledLanguage | undefined,
): ReadonlyArray<ReadonlyArray<CodeToken>> | undefined => {
  const code = lines.join("\n")
  const [theme] = useColorTheme()
  const key = `${theme}\u0000${language ?? ""}\u0000${code}`
  const syncCached = language === undefined ? undefined : highlightCache.get(key)
  const [result, setResult] = useState<{
    readonly key: string
    readonly tokens: ReadonlyArray<ReadonlyArray<CodeToken>>
  }>()

  useEffect(() => {
    if (language === undefined || syncCached !== undefined) return
    let cancelled = false
    highlight(code, language).then(
      (tokens) => {
        if (!cancelled) setResult({ key, tokens })
      },
      () => {},
    )
    return () => {
      cancelled = true
    }
  }, [code, language, key, syncCached])

  return syncCached ?? (result?.key === key ? result.tokens : undefined)
}

export const useWrittenLines = (
  lines: ReadonlyArray<string>,
  language: BundledLanguage | undefined,
): ReadonlyArray<ReadonlyArray<CodeToken> | undefined> => {
  const tokens = useHighlightedLines(lines, language)
  const [last, setLast] = useState(tokens)
  if (tokens !== undefined && tokens !== last) setLast(tokens)
  const known = tokens ?? last
  return lines.map((line, index) => {
    const at = known?.[index]
    return at !== undefined && at.map((token) => token.content).join("") === line ? at : undefined
  })
}
