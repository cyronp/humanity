import type { BundledLanguage } from "shiki"

const LABELS: Readonly<Record<string, readonly [label: string, file: string]>> = {
  ts: ["TypeScript", "ts"],
  typescript: ["TypeScript", "ts"],
  tsx: ["TSX", "tsx"],
  js: ["JavaScript", "js"],
  mjs: ["JavaScript", "js"],
  javascript: ["JavaScript", "js"],
  jsx: ["JSX", "jsx"],
  json: ["JSON", "json"],
  jsonc: ["JSON", "json"],
  css: ["CSS", "css"],
  scss: ["Sass", "scss"],
  html: ["HTML", "html"],
  xml: ["XML", "xml"],
  svg: ["SVG", "svg"],
  md: ["Markdown", "md"],
  markdown: ["Markdown", "md"],
  mdx: ["MDX", "mdx"],
  py: ["Python", "py"],
  python: ["Python", "py"],
  rs: ["Rust", "rs"],
  rust: ["Rust", "rs"],
  go: ["Go", "go"],
  java: ["Java", "java"],
  kt: ["Kotlin", "kt"],
  kotlin: ["Kotlin", "kt"],
  rb: ["Ruby", "rb"],
  ruby: ["Ruby", "rb"],
  php: ["PHP", "php"],
  cs: ["C#", "cs"],
  csharp: ["C#", "cs"],
  c: ["C", "c"],
  cpp: ["C++", "cpp"],
  swift: ["Swift", "swift"],
  vue: ["Vue", "vue"],
  svelte: ["Svelte", "svelte"],
  yml: ["YAML", "yml"],
  yaml: ["YAML", "yml"],
  toml: ["TOML", "toml"],
  sql: ["SQL", "sql"],
  graphql: ["GraphQL", "graphql"],
  docker: ["Dockerfile", "Dockerfile"],
  dockerfile: ["Dockerfile", "Dockerfile"],
  diff: ["Diff", "diff"],
  env: [".env", ".env"],
  dotenv: [".env", ".env"],
  sh: ["Shell", "sh"],
  bash: ["Shell", "sh"],
  zsh: ["Shell", "sh"],
  fish: ["Shell", "sh"],
  shell: ["Shell", "sh"],
  shellscript: ["Shell", "sh"],
  console: ["Shell", "sh"],
  cmd: ["Command Prompt", "ps1"],
  bat: ["Batch", "ps1"],
  pwsh: ["PowerShell", "ps1"],
  powershell: ["PowerShell", "ps1"],
  ps1: ["PowerShell", "ps1"],
}

const PLAIN: ReadonlySet<string> = new Set([
  "",
  "text",
  "txt",
  "plain",
  "plaintext",
  "log",
  "output",
])

export const isPlainText = (language: string): boolean => PLAIN.has(language.toLowerCase())

export const languageName = (
  language: string,
): { readonly label: string; readonly file: string } | undefined => {
  const key = language.toLowerCase()
  if (PLAIN.has(key)) return undefined
  const [label, file] = LABELS[key] ?? [language, `file.${key}`]
  return { label, file: file.includes(".") || file === "Dockerfile" ? file : `file.${file}` }
}

const GRAMMARS: Readonly<Record<string, BundledLanguage>> = {
  env: "dotenv",
  pwsh: "powershell",
  console: "bash",
}

export const grammarOf = (language: string): BundledLanguage | undefined => {
  const key = language.toLowerCase()
  return PLAIN.has(key) ? undefined : (GRAMMARS[key] ?? (key as BundledLanguage))
}

const PROMPT = /^\s*(?:\$|PS [^>]*>|>)\s+/

export const oneCommand = (code: string): string | undefined => {
  const line = code.trim()
  return line === "" || line.includes("\n") || line.startsWith("#")
    ? undefined
    : line.replace(PROMPT, "")
}
