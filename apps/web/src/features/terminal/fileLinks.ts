export interface TerminalFileLink {
  readonly start: number
  readonly end: number
  readonly path: string
  readonly line: number
  readonly column: number | null
}

const EXTENSION = "[A-Za-z][A-Za-z0-9]{0,9}"
const PATH =
  String.raw`(?:[A-Za-z]:[\\/]|\.{1,2}[\\/]|[\\/~])?(?:[\w@.+\-]+[\\/])*[\w@+\-][\w@.+\-]*\.` +
  EXTENSION

const PATTERNS: ReadonlyArray<RegExp> = [
  new RegExp(String.raw`File "(?<path>[^"]+)", line (?<line>\d+)`, "g"),
  new RegExp(String.raw`(?<path>${PATH})\((?<line>\d+),(?<column>\d+)\)`, "g"),
  new RegExp(String.raw`(?<path>${PATH}):(?<line>\d+)(?::(?<column>\d+))?`, "g"),
]

const overlaps = (links: ReadonlyArray<TerminalFileLink>, start: number, end: number) =>
  links.some((link) => start < link.end && end > link.start)

export const findFileLinks = (text: string): ReadonlyArray<TerminalFileLink> => {
  const links: Array<TerminalFileLink> = []
  for (const pattern of PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      const groups = match.groups
      if (groups === undefined || groups["path"] === undefined || groups["line"] === undefined) {
        continue
      }
      const start = match.index
      const end = start + match[0].length
      if (overlaps(links, start, end)) continue
      const before = text[start - 1]
      if (before !== undefined && /[\w/\\.]/.test(before) && !match[0].startsWith("File ")) {
        continue
      }
      if (/^\d+\.\d+$/.test(groups["path"])) continue
      links.push({
        start,
        end,
        path: groups["path"],
        line: Math.max(1, Number(groups["line"])),
        column: groups["column"] === undefined ? null : Math.max(1, Number(groups["column"])),
      })
    }
  }
  return links.toSorted((a, b) => a.start - b.start)
}

const slashes = (path: string) => path.replace(/\\/g, "/")

const normalized = (path: string) => {
  const parts: Array<string> = []
  for (const part of slashes(path).split("/")) {
    if (part === "" || part === ".") continue
    if (part === "..") parts.pop()
    else parts.push(part)
  }
  return parts.join("/")
}

const isAbsolute = (path: string) => /^([A-Za-z]:)?[\\/]/.test(path)

export const pathInFolder = (path: string, cwd: string, folder: string): string => {
  const root = slashes(folder).replace(/\/+$/, "")
  const lower = root.toLowerCase()
  if (isAbsolute(path)) {
    const absolute = slashes(path)
    return absolute.toLowerCase().startsWith(`${lower}/`)
      ? normalized(absolute.slice(root.length + 1))
      : absolute
  }
  const here = slashes(cwd).replace(/\/+$/, "")
  const inside =
    here.toLowerCase() === lower
      ? ""
      : here.toLowerCase().startsWith(`${lower}/`)
        ? here.slice(root.length + 1)
        : ""
  return normalized(inside === "" ? path : `${inside}/${path}`)
}
