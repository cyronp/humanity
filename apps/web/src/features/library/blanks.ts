import {
  type ModelDefault,
  type PromptTemplate,
  type TemplateBlank,
  templateBlanks,
  templateVariables,
} from "@humanity/contracts"

/** The template a draft came from, kept with the draft until it is sent. */
export interface UsedTemplate {
  readonly name: string
  /** The blanks it brought. Other double braces in the draft are only text. */
  readonly blanks: ReadonlyArray<string>
  readonly model: ModelDefault | null
}

export const usedTemplate = ({ name, text, model }: PromptTemplate): UsedTemplate => ({
  name,
  blanks: templateVariables(text),
  model,
})

/** The blank being written: what stood before it and after it when it was picked. */
export interface OpenBlank {
  readonly name: string
  readonly before: string
  readonly after: string
}

export const blanksLeft = (
  text: string,
  names: ReadonlyArray<string>,
): ReadonlyArray<TemplateBlank> => templateBlanks(text).filter(({ name }) => names.includes(name))

export const openBlank = (text: string, { name, start, end }: TemplateBlank): OpenBlank => ({
  name,
  before: text.slice(0, start),
  after: text.slice(end),
})

export interface Settled {
  readonly text: string
  /** How much longer the text before the blank got. */
  readonly moved: number
}

/** Puts what was written in a blank into the others of the same name. */
export const settleBlank = (text: string, open: OpenBlank | undefined): Settled => {
  const same = { text, moved: 0 }
  if (open === undefined) return same
  const { name, before, after } = open
  if (
    text.length < before.length + after.length ||
    !text.startsWith(before) ||
    !text.endsWith(after)
  ) {
    return same
  }
  const value = text.slice(before.length, text.length - after.length)
  if (value.trim() === "" || blanksLeft(value, [name]).length > 0) return same
  const filled = (part: string) => {
    let out = ""
    let from = 0
    for (const blank of blanksLeft(part, [name])) {
      out += part.slice(from, blank.start) + value
      from = blank.end
    }
    return out + part.slice(from)
  }
  const head = filled(before)
  return { text: head + value + filled(after), moved: head.length - before.length }
}

/** The blank after the caret, or before it, going around at the end. */
export const nextBlank = (
  blanks: ReadonlyArray<TemplateBlank>,
  selection: { readonly start: number; readonly end: number },
  direction: "next" | "previous",
): TemplateBlank | undefined =>
  direction === "next"
    ? (blanks.find((blank) => blank.start >= selection.end) ?? blanks[0])
    : (blanks.findLast((blank) => blank.end <= selection.start) ?? blanks.at(-1))

export type DraftPart =
  | { readonly kind: "plain"; readonly text: string }
  | { readonly kind: "blank"; readonly text: string }

export const splitBlanks = (
  text: string,
  names: ReadonlyArray<string>,
): ReadonlyArray<DraftPart> => {
  const parts: Array<DraftPart> = []
  let from = 0
  for (const { start, end } of blanksLeft(text, names)) {
    if (start > from) parts.push({ kind: "plain", text: text.slice(from, start) })
    parts.push({ kind: "blank", text: text.slice(start, end) })
    from = end
  }
  if (from < text.length) parts.push({ kind: "plain", text: text.slice(from) })
  return parts
}
