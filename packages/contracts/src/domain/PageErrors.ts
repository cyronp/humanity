import { codeFence, plural } from "../text.ts"

export interface PageError {
  readonly message: string
  readonly source: string
  readonly line: number
}

export const MAX_PAGE_ERRORS = 50

export const PAGE_ERRORS_IN_MESSAGE = 20

const MAX_ERROR_LENGTH = 2_000

export const addPageError = (
  errors: ReadonlyArray<PageError>,
  error: PageError,
): ReadonlyArray<PageError> => {
  const trimmed = {
    ...error,
    message:
      error.message.length > MAX_ERROR_LENGTH
        ? `${error.message.slice(0, MAX_ERROR_LENGTH)}…`
        : error.message,
  }
  return [...errors, trimmed].slice(-MAX_PAGE_ERRORS)
}

const where = (error: PageError) =>
  error.source === "" ? "" : ` (${error.source}${error.line > 0 ? `:${error.line}` : ""})`

export const pageErrorsMessage = (url: string, errors: ReadonlyArray<PageError>): string => {
  const shown = errors.slice(-PAGE_ERRORS_IN_MESSAGE)
  const body = shown.map((error) => `${error.message}${where(error)}`).join("\n")
  const fence = codeFence(body)
  const omitted =
    errors.length > shown.length ? ` (the last ${shown.length} of ${errors.length})` : ""
  return [
    `The page at ${url} logged ${plural(errors.length, "error")} in its console${omitted}:`,
    `${fence}text`,
    body,
    fence,
  ].join("\n")
}
