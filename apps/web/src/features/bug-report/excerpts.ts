import {
  type ChecksResult,
  describePageIssue,
  type PageIssue,
  plural,
  redactText,
} from "@humanity/contracts"

export interface CodePlace {
  readonly path: string
  readonly line: number
}

const PLACE = /(?:^|[\s("'`])((?:\.{0,2}\/)?[\w@.-]+(?:[\\/][\w@.()[\]-]+)*\.[a-z]{1,5})[:(](\d+)/gi
const MAX_PLACES = 3
const AROUND = 4

/** The places in the project an error names, first ones first. */
export const codePlaces = (text: string, root = ""): ReadonlyArray<CodePlace> => {
  const base = root.replaceAll("\\", "/").replace(/\/$/, "")
  const plain = text
    .replaceAll("\\", "/")
    .replaceAll(base === "" ? "\u0000" : `${base}/`, "")
    .replace(/https?:\/\/[^/\s]+\//g, "")
    .replace(/\?[tv]=[\w.]+/g, "")
  const found = new Map<string, CodePlace>()
  for (const [, raw = "", line = "0"] of plain.matchAll(PLACE)) {
    const path = raw.replace(/^\.\//, "")
    if (path.includes("node_modules") || path.startsWith("/") || path.startsWith("..")) continue
    found.set(`${path}:${line}`, { path, line: Number(line) })
  }
  return [...found.values()].slice(0, MAX_PLACES)
}

export const excerptOf = (place: CodePlace, content: string): string | undefined => {
  const lines = content.split(/\r?\n/)
  if (place.line < 1 || place.line > lines.length) return undefined
  const from = Math.max(1, place.line - AROUND)
  const shown = lines.slice(from - 1, place.line + AROUND)
  const width = String(from + shown.length).length
  return redactText(
    [
      `${place.path}:${place.line}`,
      ...shown.map(
        (text, index) =>
          `${from + index === place.line ? ">" : " "} ${String(from + index).padStart(width)}  ${text}`,
      ),
    ].join("\n"),
  )
}

const MAX_ERRORS = 8_000

/** What a report starts from when a check failed. */
export const checksReport = (results: ReadonlyArray<ChecksResult>) => {
  const failed = results.filter((result) => result.outcome === "failed")
  const names = failed.map((result) => result.suite).join(", ")
  return {
    title: `${names} ${failed.length === 1 ? "fails" : "fail"}`,
    steps: failed.map((result, index) => `${index + 1}. Run \`${result.command}\``).join("\n"),
    expected: failed.length === 1 ? "The check passes." : "The checks pass.",
    errors: failed
      .map((result) => `${result.suite}\n${result.output}`)
      .join("\n\n")
      .slice(-MAX_ERRORS),
  }
}

/** What a report starts from on a page. */
export const pageReport = (
  url: string,
  size: string | undefined,
  issues: ReadonlyArray<PageIssue>,
) => ({
  title: issues.length === 0 ? "" : `${plural(issues.length, "error")} on a page`,
  steps: `1. Open ${url}`,
  page: [url, size].filter((part) => part !== undefined).join(", "),
  ...(issues.length === 0
    ? {}
    : { errors: issues.map(describePageIssue).join("\n").slice(-MAX_ERRORS) }),
})
