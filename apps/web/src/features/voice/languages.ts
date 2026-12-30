import { SPEECH_LANGUAGES, type SpeechLanguage } from "@humanity/contracts"

export const RECENT_LANGUAGES = 5

const BY_CODE = new Map(SPEECH_LANGUAGES.map((language) => [language.code.toLowerCase(), language]))

const OTHER_TAGS: Readonly<Record<string, string>> = {
  nb: "no-bokmål",
  nn: "no-nynorsk",
  no: "no-bokmål",
  iw: "he",
  in: "id",
  uz: "uz-latn",
  ku: "ku-kurmanji",
  kmr: "ku-kurmanji",
  ckb: "ku-sorani",
  "sr-latn": "sr_latn",
  "zh-tw": "zh-hant",
  "zh-hk": "zh-hant",
  "zh-mo": "zh-hant",
  zh: "zh-hans",
}

export const speechLanguage = (code: string): SpeechLanguage | undefined =>
  BY_CODE.get(code.toLowerCase())

const languageOfTag = (tag: string): SpeechLanguage | undefined => {
  const parts = tag.toLowerCase().split("-")
  for (let length = parts.length; length > 0; length--) {
    const prefix = parts.slice(0, length).join("-")
    const found = BY_CODE.get(OTHER_TAGS[prefix] ?? prefix)
    if (found !== undefined) return found
  }
  return undefined
}

const ENGLISH = speechLanguage("en")!

const unique = (languages: ReadonlyArray<SpeechLanguage>) => [...new Set(languages)]

export const dictationLanguages = (
  chosen: ReadonlyArray<string>,
  browser: ReadonlyArray<string>,
): readonly [SpeechLanguage, ...Array<SpeechLanguage>] => {
  const known = [...chosen.map(speechLanguage), ...browser.map(languageOfTag), ENGLISH].filter(
    (language) => language !== undefined,
  )
  const [first = ENGLISH, ...others] = unique(known).slice(0, RECENT_LANGUAGES)
  return [first, ...others]
}

export const choosing = (code: string, chosen: ReadonlyArray<string>): ReadonlyArray<string> =>
  [code, ...chosen.filter((other) => other !== code)].slice(0, RECENT_LANGUAGES)

export const byName = (languages: ReadonlyArray<SpeechLanguage>): ReadonlyArray<SpeechLanguage> =>
  [...languages].sort((a, b) => a.name.localeCompare(b.name))
