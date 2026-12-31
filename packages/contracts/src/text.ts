export const trimTrailing = (text: string, characters: string): string => {
  let end = text.length
  while (end > 0 && characters.includes(text[end - 1]!)) end--
  return text.slice(0, end)
}

export const trimCharacters = (text: string, characters: string): string => {
  let start = 0
  while (start < text.length && characters.includes(text[start]!)) start++
  return trimTrailing(text.slice(start), characters)
}

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`

export const PASTED_TEXT = /^Pasted text \((\d+) lines?\):\n/

export const pastedText = (text: string): string =>
  `Pasted text (${plural(text.trimEnd().split(/\r\n|\r|\n/).length, "line")}):\n${text}`

export const promptTitle = (prompt: string, limit: number): string =>
  (prompt.trim().replace(PASTED_TEXT, "").trim().split("\n")[0] ?? "").slice(0, limit)

export const codeFence = (text: string): string =>
  "`".repeat(Math.max(3, ...[...text.matchAll(/`{3,}/g)].map((match) => match[0].length + 1)))

const windowsName = (segment: string): string => {
  const stream = segment.indexOf(":")
  let end = stream <= 0 || /^[A-Za-z]:$/.test(segment) ? segment.length : stream
  while (end > 0 && (segment[end - 1] === "." || segment[end - 1] === " ")) end--
  return end === 0 ? segment : segment.slice(0, end)
}

export const windowsPath = (path: string): string => path.split(/[\\/]/).map(windowsName).join("/")
