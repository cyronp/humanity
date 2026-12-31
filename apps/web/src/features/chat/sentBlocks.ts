import { BUG_REPORT_LABELS, PASTED_TEXT, plural } from "@humanity/contracts"
import type { BlockLabel } from "./blocks.ts"

export interface SentBlock extends BlockLabel {
  readonly text: string
}

export interface SentMessage {
  readonly text: string
  readonly blocks: ReadonlyArray<SentBlock>
}

interface Reader {
  readonly start: RegExp
  readonly label: (match: RegExpExecArray, text: string) => BlockLabel
  readonly length?: (match: RegExpExecArray, text: string) => number | undefined
  readonly body?: (text: string) => string
}

const lineCount = (text: string) => text.trimEnd().split("\n").length

const fenced = (_: RegExpExecArray, text: string): number | undefined => {
  const open = /^(`{3,}).*$/m.exec(text)
  if (open === null) return undefined
  const mark = open[1] ?? "```"
  const from = open.index + open[0].length
  const close = new RegExp(`^${mark}[ \\t]*$`, "m").exec(text.slice(from))
  return close === null ? undefined : from + close.index + close[0].length
}

const fencedLines = (text: string): number => {
  const length = fenced(/^/.exec("") as RegExpExecArray, text)
  return length === undefined ? lineCount(text) : Math.max(1, lineCount(text.slice(0, length)) - 4)
}

const firstLines = (text: string, count: number): number => {
  let end = 0
  for (let line = 0; line < count; line++) {
    const next = text.indexOf("\n", end)
    if (next === -1) return text.length
    end = next + 1
  }
  return end - 1
}

const CHECKS_END = "Fix what fails, then run the checks again."

const READERS: ReadonlyArray<Reader> = [
  {
    start: /^\d+ checks? failed\.\n\n`/,
    label: (_, text) => ({
      kind: "checks",
      title: "Checks output",
      detail: [...text.matchAll(/^`([^`\n]+)` failed/gm)].map((match) => match[1]).join(", "),
    }),
    length: (_, text) => {
      const at = text.indexOf(CHECKS_END)
      return at === -1 ? undefined : at + CHECKS_END.length
    },
  },
  {
    start: /^My review comments on ([^\n]+) \((\d+)\):\n/,
    label: (match) => ({
      kind: "comments",
      title: plural(Number(match[2]), "review comment"),
      detail: match[1],
    }),
  },
  {
    start: /^(?:A comment|Comments) on the ((?:pull|merge) request [#!]\d+) \([^\n]+ to address:\n/,
    label: (match) => ({ kind: "comments", title: "Review comments", detail: match[1] }),
  },
  {
    start: /^Issue #(\d+): ([^\n]+)\n\nhttps?:\/\//,
    label: (match) => ({ kind: "issue", title: `Issue #${match[1] ?? ""}`, detail: match[2] }),
  },
  {
    start: /^From terminal ([^\n]+):\n\n`{3,}console\n/,
    label: (match, text) => ({
      kind: "terminal",
      title: match[1] ?? "Terminal",
      detail: plural(fencedLines(text), "line"),
    }),
    length: fenced,
  },
  {
    start:
      /^This command failed with exit code [^\n]+ in [^\n]+:\n\n`{3,}console\n(?:\$ ([^\n]+)\n)?/,
    label: (match, text) => ({
      kind: "terminal",
      title: match[1] ?? "Failed command",
      detail: plural(fencedLines(text), "line"),
    }),
    length: fenced,
  },
  {
    start: /^The page at \S+ had ([^\n]+):\n`{3,}text\n/,
    label: (match) => ({ kind: "page", title: "Page errors", detail: match[1] }),
    length: fenced,
  },
  {
    start: /^Element picked in the Browser: `([^`\n]+)`/,
    label: (match) => ({ kind: "element", title: "Picked element", detail: match[1] }),
    length: fenced,
  },
  {
    start: /^Layout change wanted on [^\n]+, seen at \d+×\d+\.\n/,
    label: () => ({ kind: "element", title: "Layout change" }),
  },
  {
    start: /^The check "([^"\n]+)" failed[^\n]*\. The end of its log[^\n]*:\n\n`{3,}/,
    label: (match) => ({ kind: "log", title: "Check log", detail: match[1] }),
    length: fenced,
  },
  {
    start: new RegExp(`^# ([^\\n]+)\\n\\n## (?:${Object.values(BUG_REPORT_LABELS).join("|")})\\n`),
    label: (match) => ({ kind: "page", title: "Bug report", detail: match[1] }),
  },
  {
    start: PASTED_TEXT,
    label: (match) => ({
      kind: "paste",
      title: "Pasted text",
      detail: plural(Number(match[1]), "line"),
    }),
    length: (match, text) => firstLines(text, Number(match[1]) + 1),
    body: (text) => text.slice(text.indexOf("\n") + 1),
  },
  {
    start: /^From the agent’s reply:\n>/,
    label: (_, text) => ({
      kind: "citation",
      title: "Agent reply",
      detail: unquoted(text).replaceAll(/\s+/g, " "),
    }),
    length: (_, text) => /^[^\n]*(?:\n>[^\n]*)+/.exec(text)?.[0].length,
    body: (text) => unquoted(text),
  },
]

const unquoted = (text: string): string =>
  text
    .split("\n")
    .slice(1)
    .map((line) => line.replace(/^> ?/, ""))
    .join("\n")

const readAt = (text: string) => {
  for (const reader of READERS) {
    const match = reader.start.exec(text)
    if (match !== null) return { reader, match }
  }
  return undefined
}

const nextParagraph = (text: string, from: number): number => {
  const gap = text.indexOf("\n\n", from)
  if (gap === -1) return text.length
  let at = gap
  while (text[at] === "\n") at++
  return at
}

export const readSentMessage = (raw: string): SentMessage => {
  const text = raw.replaceAll("\r\n", "\n")
  const blocks: Array<SentBlock> = []
  const typed: Array<string> = []
  let at = 0
  let proseFrom = 0
  const keepProse = (until: number) => {
    const prose = text.slice(proseFrom, until).trim()
    if (prose !== "") typed.push(prose)
  }
  while (at < text.length) {
    const rest = text.slice(at)
    const found = readAt(rest)
    if (found === undefined) {
      at = nextParagraph(text, at)
      continue
    }
    keepProse(at)
    const { reader, match } = found
    let end = reader.length?.(match, rest)
    if (end === undefined) {
      end = nextParagraph(rest, match[0].length)
      while (end < rest.length && readAt(rest.slice(end)) === undefined)
        end = nextParagraph(rest, end)
    }
    const block = rest.slice(0, end).trimEnd()
    blocks.push({ ...reader.label(match, block), text: reader.body?.(block) ?? block })
    at += end
    while (text[at] === "\n") at++
    proseFrom = at
  }
  keepProse(text.length)
  return blocks.length === 0 ? { text: raw, blocks } : { text: typed.join("\n\n"), blocks }
}
