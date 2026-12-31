import { localUrlRanges, trimTrailing } from "@humanity/contracts"
import { findFileLinks } from "@/features/terminal/fileLinks"
import { traceRange } from "./stackTrace.ts"

export type RichToken =
  | { readonly kind: "text"; readonly text: string }
  | {
      readonly kind: "link"
      readonly text: string
      readonly href: string
      readonly label: string | undefined
    }
  | { readonly kind: "code"; readonly text: string; readonly code: string }
  | {
      readonly kind: "file"
      readonly text: string
      readonly path: string
      readonly line: number | null
    }
  | { readonly kind: "name"; readonly text: string }
  | {
      readonly kind: "item"
      readonly text: string
      readonly symbol: "#" | "!"
      readonly number: number
      readonly repo: string | undefined
    }
  | { readonly kind: "color"; readonly text: string }
  | { readonly kind: "skill"; readonly text: string }

interface Placed {
  readonly start: number
  readonly end: number
  readonly token: RichToken
}

const MARKDOWN_LINK =
  /\[([^\]\n]+)\]\((https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*|\/projects\/[^\s()]+)\)/g
const WEB_URL = /\bhttps?:\/\/[^\s<>"'`]+|(?<![\w./@-])(?:github|gitlab)\.com\/[^\s<>"'`]+/gi
const BARE_FORGE = /(?<![\w./@:-])(?:github|gitlab)\.com\/[^\s<>"'`]+/gi
const THREAD_PATH = /(?<![\w./:-])\/projects\/[\w%.-]+\/sessions\/[\w%.-]+/g
const BARE_LOCAL =
  /(?<![\w./@:-])(?:localhost|127\.0\.0\.1):\d{2,5}(?![\w-])(?:[/?#][^\s"'<>`]*)?/gi
const INLINE_CODE = /(?<!`)(`+)(?!`)([^\n]*?[^`\n])\1(?!`)/g
const ITEM = /(?<![\w&/#!.-])((?:[\w.-]+\/)+[\w.-]+)?([#!])([1-9]\d{0,6})(?![\w-]|\.\d)/g
const HEX = /(?<![\w&/#])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi
const COLOR_CALL = /\b(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab)\([^()\n]{3,60}\)/gi
const NAME = /(?<![\w/@.#:\\-])\w[\w.-]*(?:\/[\w.@-]+)+(?![\w/\\])/g
const SKILL = /(?<=^|\s)(?:\$[a-z][\w.-]*(?::[\w.-]+)*|\/[a-z][\w-]*(?::[\w-]+)*)(?![\w/.:-])/gi
const NAMED_ITEM =
  /(?:\b(?:issues?|prs?|mrs?|pulls?|requests?|fix(?:e[sd])?|close[sd]?|resolve[sd]?|gh|and)|,)\s*$/i

const TRAILING = ".,;:!?'\"*_"

export const trimUrl = (raw: string): string => {
  let url = trimTrailing(raw, TRAILING)
  for (const [open, close] of [
    ["(", ")"],
    ["[", "]"],
  ] as const) {
    while (url.endsWith(close) && url.split(close).length > url.split(open).length)
      url = trimTrailing(url.slice(0, -1), TRAILING)
  }
  return url
}

const isShortColor = (hex: string): boolean =>
  (/\d/.test(hex) && /[a-f]/i.test(hex)) || /^([a-f])\1+$/i.test(hex)

const proseColor = (text: string): boolean => text.length > 5 || isShortColor(text.slice(1))

export const isColor = (text: string): boolean =>
  /^#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})$/i.test(text) ||
  (/^(?:rgba?|hsla?|hwb|oklch|oklab|lch|lab)\([^()\n]{3,60}\)$/i.test(text) && /\d/.test(text))

const at = (match: RegExpExecArray, text: string, token: RichToken): Placed => ({
  start: match.index,
  end: match.index + text.length,
  token,
})

const every = (
  text: string,
  pattern: RegExp,
  read: (match: RegExpExecArray) => Placed | undefined,
): ReadonlyArray<Placed> =>
  [...text.matchAll(pattern)].flatMap((match) => {
    const placed = read(match)
    return placed === undefined ? [] : [placed]
  })

const links = (text: string): ReadonlyArray<Placed> => [
  ...every(text, MARKDOWN_LINK, (match) =>
    at(match, match[0], {
      kind: "link",
      text: match[0],
      href: match[2] ?? "",
      label: match[1],
    }),
  ),
  ...every(text, INLINE_CODE, (match) =>
    at(match, match[0], { kind: "code", text: match[0], code: (match[2] ?? "").trim() }),
  ),
  ...every(text, WEB_URL, (match) => {
    const url = trimUrl(match[0])
    const href = /^https?:/i.test(url) ? url : `https://${url}`
    return URL.canParse(href)
      ? at(match, url, { kind: "link", text: url, href, label: undefined })
      : undefined
  }),
  ...localUrlRanges(text).map(({ start, end, url }) => ({
    start,
    end,
    token: { kind: "link", text: text.slice(start, end), href: url, label: undefined } as const,
  })),
  ...every(text, BARE_LOCAL, (match) => {
    const url = trimUrl(match[0])
    return at(match, url, { kind: "link", text: url, href: `http://${url}`, label: undefined })
  }),
  ...every(text, THREAD_PATH, (match) =>
    at(match, match[0], { kind: "link", text: match[0], href: match[0], label: undefined }),
  ),
]

const references = (text: string): ReadonlyArray<Placed> => [
  ...every(text, BARE_FORGE, (match) => {
    const url = trimUrl(match[0])
    const href = `https://${url}`
    return URL.canParse(href)
      ? at(match, url, { kind: "link", text: url, href, label: undefined })
      : undefined
  }),
  ...every(text, COLOR_CALL, (match) =>
    /\d/.test(match[0]) ? at(match, match[0], { kind: "color", text: match[0] }) : undefined,
  ),
  ...every(text, HEX, (match) =>
    proseColor(match[0]) ? at(match, match[0], { kind: "color", text: match[0] }) : undefined,
  ),
  ...every(text, ITEM, (match) => {
    const number = Number(match[3])
    const repo = match[1]
    const named = NAMED_ITEM.test(text.slice(Math.max(0, match.index - 20), match.index))
    if (repo === undefined && number < 10 && !named) return undefined
    return at(match, match[0], {
      kind: "item",
      text: match[0],
      symbol: match[2] === "!" ? "!" : "#",
      number,
      repo,
    })
  }),
  ...findFileLinks(text).map(({ start, end, path, line }) => ({
    start,
    end,
    token: { kind: "file", text: text.slice(start, end), path, line } as const,
  })),
  ...every(text, NAME, (match) => {
    const name = trimTrailing(match[0], ".")
    return at(match, name, { kind: "name", text: name })
  }),
  ...every(text, SKILL, (match) => at(match, match[0], { kind: "skill", text: match[0] })),
]

const inOrder = (text: string, found: ReadonlyArray<Placed>): ReadonlyArray<RichToken> => {
  const taken: Array<Placed> = []
  for (const each of found) {
    if (taken.some((other) => each.start < other.end && each.end > other.start)) continue
    taken.push(each)
  }
  const tokens: Array<RichToken> = []
  let from = 0
  for (const { start, end, token } of taken.toSorted((a, b) => a.start - b.start)) {
    if (start > from) tokens.push({ kind: "text", text: text.slice(from, start) })
    tokens.push(token)
    from = end
  }
  if (from < text.length) tokens.push({ kind: "text", text: text.slice(from) })
  return tokens
}

export const richTokens = (text: string): ReadonlyArray<RichToken> =>
  inOrder(text, [...links(text), ...references(text)])

export const referenceTokens = (text: string): ReadonlyArray<RichToken> =>
  inOrder(text, references(text))

export const draftTokens = (text: string, skills: ReadonlySet<string>): ReadonlyArray<RichToken> =>
  inOrder(text, [
    ...links(text),
    ...every(text, SKILL, (match) =>
      skills.has(match[0]) ? at(match, match[0], { kind: "skill", text: match[0] }) : undefined,
    ),
  ]).map((token) =>
    token.kind === "skill" || (token.kind === "link" && token.label === undefined)
      ? token
      : { kind: "text", text: token.text },
  )

export type SentPart =
  | { readonly kind: "prose"; readonly text: string }
  | { readonly kind: "fence"; readonly text: string }
  | { readonly kind: "trace"; readonly text: string }
  | { readonly kind: "link"; readonly href: string; readonly text: string }

const OPENING = /^ {0,3}(`{3,}|~{3,})([^`]*)$/

const fenceEnd = (lines: ReadonlyArray<string>, from: number): number | undefined => {
  const mark = OPENING.exec(lines[from] ?? "")?.[1]
  if (mark === undefined) return undefined
  const closing = new RegExp(`^ {0,3}\\${mark[0] ?? "`"}{${mark.length},}\\s*$`)
  const end = lines.findIndex((line, index) => index > from && closing.test(line))
  return end === -1 ? undefined : end + 1
}

export const loneLink = (line: string): { href: string; text: string } | undefined => {
  const [token, ...rest] = inOrder(line.trim(), links(line.trim()))
  return token?.kind === "link" && token.label === undefined && rest.length === 0
    ? { href: token.href, text: token.text }
    : undefined
}

export const sentParts = (text: string): ReadonlyArray<SentPart> => {
  const lines = text.split(/\r?\n/)
  const parts: Array<SentPart> = []
  let prose: Array<string> = []
  const flush = () => {
    const kept = prose
      .join("\n")
      .replace(/^(?:[ \t]*\n)+/, "")
      .trimEnd()
    if (kept !== "") parts.push({ kind: "prose", text: kept })
    prose = []
  }
  let index = 0
  let trace = traceRange(lines, 0)
  while (index < lines.length) {
    const line = lines[index] ?? ""
    const end = fenceEnd(lines, index)
    if (end !== undefined) {
      flush()
      parts.push({ kind: "fence", text: lines.slice(index, end).join("\n") })
      index = end
      if (trace !== undefined && trace.start < end) trace = traceRange(lines, end)
      continue
    }
    if (trace?.start === index) {
      flush()
      parts.push({ kind: "trace", text: lines.slice(trace.start, trace.end).join("\n") })
      index = trace.end
      trace = traceRange(lines, index)
      continue
    }
    const link = loneLink(line)
    if (link !== undefined) {
      flush()
      parts.push({ kind: "link", ...link })
    } else prose.push(line)
    index++
  }
  flush()
  return parts
}

export const RICH_REFERENCE = "https://reference.humanity.invalid/"
export const LONE_ADDRESS = "https://card.humanity.invalid/"

const carriedBy =
  (prefix: string) =>
  (href: string): string | undefined => {
    if (!href.startsWith(prefix)) return undefined
    try {
      return decodeURIComponent(href.slice(prefix.length))
    } catch {
      return undefined
    }
  }

export const richReference = carriedBy(RICH_REFERENCE)
export const loneAddress = carriedBy(LONE_ADDRESS)

interface MarkdownNode {
  readonly type: string
  readonly value?: string
  url?: string
  children?: Array<MarkdownNode>
}

const UNTOUCHED = new Set(["link", "linkReference", "definition", "inlineCode", "code", "html"])

const markReferences = (node: MarkdownNode) => {
  if (node.children === undefined || UNTOUCHED.has(node.type)) return
  node.children = node.children.flatMap((child): Array<MarkdownNode> => {
    if (child.type !== "text" || child.value === undefined) {
      markReferences(child)
      return [child]
    }
    const tokens = referenceTokens(child.value)
    if (tokens.every((token) => token.kind === "text")) return [child]
    return tokens.map((token) =>
      token.kind === "text"
        ? { type: "text", value: token.text }
        : {
            type: "link",
            url: RICH_REFERENCE + encodeURIComponent(token.text),
            children: [{ type: "text", value: token.text }],
          },
    )
  })
}

const isBare = (link: MarkdownNode): boolean => {
  const [label, ...more] = link.children ?? []
  if (label?.type !== "text" || more.length > 0) return false
  const address = (text = "") => text.replace(/^https?:\/\//i, "").replace(/\/$/, "")
  return /^https?:/i.test(link.url ?? "") && address(label.value) === address(link.url)
}

const markLoneAddresses = (root: MarkdownNode) => {
  for (const block of root.children ?? []) {
    if (block.type !== "paragraph" || block.children === undefined) continue
    const shown = block.children.filter(
      (child) => child.type !== "text" || child.value?.trim() !== "",
    )
    const [link] = shown
    if (shown.length !== 1 || link?.type !== "link" || !isBare(link)) continue
    link.url = LONE_ADDRESS + encodeURIComponent(link.url ?? "")
  }
}

export const remarkReferences = () => (root: MarkdownNode) => {
  markLoneAddresses(root)
  markReferences(root)
}

export const referenceOf = (text: string): RichToken | undefined => {
  const [token, ...rest] = inOrder(` ${text}`, references(` ${text}`)).filter(
    (each) => each.text !== " ",
  )
  if (token !== undefined && rest.length === 0 && token.text === text) return token
  const single = ITEM_ALONE.exec(text)
  return single === null
    ? undefined
    : {
        kind: "item",
        text,
        symbol: single[1] === "!" ? "!" : "#",
        number: Number(single[2]),
        repo: undefined,
      }
}

const ITEM_ALONE = /^([#!])([1-9]\d{0,6})$/
