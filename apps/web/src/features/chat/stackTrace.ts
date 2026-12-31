const FRAMES: ReadonlyArray<RegExp> = [
  /^\s*at .*(?:\d+:\d+\)?|\(native\)|<anonymous>\)?)\s*$/,
  /^\s*at [\w$.<>/]+\(.*\)\s*$/,
  /^\s*at .+ in .+:line \d+\s*$/,
  /^\s+at \S+:\d+(?::\d+)?\s*$/,
  /^\s*File "[^"]+", line \d+/,
  /^\s+\S+\.go:\d+/,
  /^\s*(?:from )?\S+\.rb:\d+:in /,
]

const LIBRARY =
  /node_modules|\bnode:|<anonymous>|\(native\)|site-packages|dist-packages|[\\/]lib[\\/]python|\.cargo[\\/]|[\\/]rustc[\\/]|[\\/]go[\\/]pkg[\\/]mod|[\\/]usr[\\/](?:local[\\/])?(?:lib|go)[\\/]|^\s*at (?:java|javax|jdk|sun|org\.junit|org\.springframework|System|Microsoft)\./

const ERROR_LINE = /^\s*(?:[\w$]+\.)*[\w$]*(?:Error|Exception|Warning|Panic|Failure)\b/i
const HEAD_LINE = /error|exception|panic|traceback|fail|:\s*$|^\s*(?:[\w$]+\.)*[A-Z][\w$]*:\s/i
const FENCE = /^\s*(?:`{3,}|~{3,})/

export type TraceEntry =
  | { readonly kind: "line"; readonly text: string }
  | { readonly kind: "frame"; readonly lines: ReadonlyArray<string> }
  | { readonly kind: "library"; readonly frames: number; readonly lines: ReadonlyArray<string> }

const isFrame = (line: string): boolean => FRAMES.some((frame) => frame.test(line))

const continues = (line: string, previous: string): boolean =>
  /^\s*File "/.test(previous) && /^\s{2,}\S/.test(line) && !isFrame(line)

export const parseTrace = (text: string): ReadonlyArray<TraceEntry> | undefined => {
  const lines = text.replace(/\s+$/, "").split(/\r?\n/)
  if (lines.filter(isFrame).length < 2) return undefined
  const entries: Array<TraceEntry> = []
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? ""
    if (!isFrame(line)) {
      entries.push({ kind: "line", text: line })
      continue
    }
    const frame = [line]
    while (continues(lines[index + 1] ?? "", line) && frame.length < 3) {
      index++
      frame.push(lines[index] ?? "")
    }
    if (!LIBRARY.test(line)) {
      entries.push({ kind: "frame", lines: frame })
      continue
    }
    const last = entries.at(-1)
    if (last?.kind === "library") {
      entries[entries.length - 1] = {
        kind: "library",
        frames: last.frames + 1,
        lines: [...last.lines, ...frame],
      }
    } else entries.push({ kind: "library", frames: 1, lines: frame })
  }
  return entries
}

export const isTrace = (text: string): boolean => {
  const lines = text.trim().split(/\r?\n/)
  const frames = lines.filter(isFrame).length
  return frames >= 2 && frames * 4 >= lines.length
}

export const traceRange = (
  lines: ReadonlyArray<string>,
  from: number,
): { readonly start: number; readonly end: number } | undefined => {
  const first = lines.findIndex((line, index) => index >= from && isFrame(line))
  if (first === -1) return undefined
  let end = first
  let frames = 0
  while (end < lines.length) {
    const line = lines[end] ?? ""
    if (isFrame(line)) frames++
    else if (!continues(line, lines[end - 1] ?? "")) break
    end++
  }
  if (frames < 2) return end >= lines.length ? undefined : traceRange(lines, end)
  if (ERROR_LINE.test(lines[end] ?? "")) end++
  const before = lines[first - 1]
  const headed =
    first > from && before !== undefined && HEAD_LINE.test(before) && !FENCE.test(before)
  return { start: headed ? first - 1 : first, end }
}
