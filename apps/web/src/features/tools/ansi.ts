export interface AnsiSegment {
  readonly text: string
  readonly color?: string
  readonly bold?: boolean
  readonly dim?: boolean
  readonly underline?: boolean
}

const COLORS: Record<number, string> = {
  30: "text-ansi-bright-black",
  31: "text-ansi-red",
  32: "text-ansi-green",
  33: "text-ansi-yellow",
  34: "text-ansi-blue",
  35: "text-ansi-magenta",
  36: "text-ansi-cyan",
  37: "text-ansi-white",
  90: "text-ansi-bright-black",
  91: "text-ansi-bright-red",
  92: "text-ansi-bright-green",
  93: "text-ansi-bright-yellow",
  94: "text-ansi-bright-blue",
  95: "text-ansi-bright-magenta",
  96: "text-ansi-bright-cyan",
  97: "text-ansi-bright-white",
}

interface Style {
  color?: string
  bold?: boolean
  dim?: boolean
  underline?: boolean
}

const applyCodes = (style: Style, codes: ReadonlyArray<number>): Style => {
  let next: Style = { ...style }
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i] ?? 0
    if (code === 0) next = {}
    else if (code === 1) next.bold = true
    else if (code === 2) next.dim = true
    else if (code === 4) next.underline = true
    else if (code === 22) {
      delete next.bold
      delete next.dim
    } else if (code === 24) delete next.underline
    else if (code === 39) delete next.color
    else if (COLORS[code] !== undefined) next.color = COLORS[code]
    else if (code === 38 || code === 48) i += codes[i + 1] === 5 ? 2 : 4
  }
  return next
}

// eslint-disable-next-line no-control-regex
const ESCAPE = /\u001b\[([0-9;]*)([A-Za-z])/g

export const parseAnsi = (input: string): Array<AnsiSegment> => {
  const segments: Array<AnsiSegment> = []
  let style: Style = {}
  let last = 0
  const push = (text: string) => {
    if (text === "") return
    const previous = segments.at(-1)
    const same =
      previous !== undefined &&
      previous.color === style.color &&
      previous.bold === style.bold &&
      previous.dim === style.dim &&
      previous.underline === style.underline
    if (same) segments[segments.length - 1] = { ...previous, text: previous.text + text }
    else segments.push({ text, ...style })
  }
  for (const match of input.matchAll(ESCAPE)) {
    push(input.slice(last, match.index))
    last = match.index + match[0].length
    if (match[2] === "m") {
      const codes = (match[1] ?? "").split(";").map((part) => (part === "" ? 0 : Number(part)))
      style = applyCodes(style, codes)
    }
  }
  push(input.slice(last))
  return segments
}

export const stripAnsi = (input: string): string => input.replace(ESCAPE, "")
