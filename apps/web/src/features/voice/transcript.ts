export interface HeardWord {
  readonly text: string
  readonly start: number
  readonly end: number
  readonly join?: boolean
}

export type SpeechEvent =
  | { readonly type: "commit" | "replace"; readonly words: ReadonlyArray<HeardWord> }
  | {
      readonly type: "partial"
      readonly open: ReadonlyArray<HeardWord>
      readonly tail: ReadonlyArray<HeardWord>
    }
  | { readonly type: "eou"; readonly at: number; readonly p: number }

export interface Transcript {
  readonly committed: ReadonlyArray<HeardWord>
  readonly open: ReadonlyArray<HeardWord>
}

export interface SpokenWord {
  readonly text: string
  readonly settled: boolean
}

export const EMPTY_TRANSCRIPT: Transcript = { committed: [], open: [] }

const SETTLES_AFTER_SECONDS = 2
const CUT_OFF = /(?:\.\.\.|…)$/

const withoutCutOff = (words: ReadonlyArray<HeardWord>): ReadonlyArray<HeardWord> =>
  words.map((word, index) =>
    index === words.length - 1 ? { ...word, text: word.text.replace(CUT_OFF, "") } : word,
  )

export const hear = (transcript: Transcript, events: ReadonlyArray<SpeechEvent>): Transcript =>
  events.reduce<Transcript>((heard, event) => {
    switch (event.type) {
      case "commit":
        return { committed: [...heard.committed, ...withoutCutOff(event.words)], open: [] }
      case "replace":
        return { committed: event.words, open: [] }
      case "partial":
        return { ...heard, open: [...event.open, ...event.tail] }
      case "eou":
        return heard
    }
  }, transcript)

export const spokenWords = ({ committed, open }: Transcript): ReadonlyArray<SpokenWord> => {
  const newest = open.at(-1)?.end ?? 0
  return [
    ...committed.map((word) => ({ word, settled: true })),
    ...open.map((word) => ({ word, settled: word.end <= newest - SETTLES_AFTER_SECONDS })),
  ].map(({ word, settled }, index) => ({
    text: index === 0 || word.join === true ? word.text : ` ${word.text}`,
    settled,
  }))
}

export const spokenText = (words: ReadonlyArray<SpokenWord>): string =>
  words.map(({ text }) => text).join("")

export const finishedText = (transcript: Transcript): string =>
  spokenText(spokenWords(transcript)).replace(CUT_OFF, "").trim()

export const withDictation = (
  draft: string,
  caret: number,
  dictated: string,
): { readonly text: string; readonly start: number; readonly caret: number } => {
  if (dictated === "") return { text: draft, start: caret, caret }
  const before = draft.slice(0, caret)
  const after = draft.slice(caret)
  const lead = before === "" || /\s$/.test(before) ? "" : " "
  const tail = after === "" || /^\s/.test(after) ? "" : " "
  const head = `${before}${lead}${dictated}`
  return {
    text: `${head}${tail}${after}`,
    start: before.length + lead.length,
    caret: head.length,
  }
}
