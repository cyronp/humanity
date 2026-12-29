/** The part of the Web Speech API Humanity uses, with recognition kept on this device. */
interface SpeechAlternative {
  readonly transcript: string
}
interface SpeechResult {
  readonly isFinal: boolean
  readonly length: number
  readonly [index: number]: SpeechAlternative
}
export interface SpeechResultEvent {
  readonly results: { readonly length: number; readonly [index: number]: SpeechResult }
}
export interface Recognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  processLocally?: boolean
  onresult: ((event: SpeechResultEvent) => void) | null
  onerror: ((event: { readonly error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
type Availability = "available" | "downloadable" | "downloading" | "unavailable"
interface LocalOptions {
  readonly langs: ReadonlyArray<string>
  readonly processLocally: true
}
export interface RecognitionClass {
  new (): Recognition
  readonly available?: (options: LocalOptions) => Promise<Availability>
  readonly install?: (options: LocalOptions) => Promise<boolean>
}

export type SpeechSupport = "checking" | "ready" | "installable" | "installing" | "unavailable"

export const recognitionClass = (
  scope: object | undefined = typeof window === "undefined" ? undefined : window,
): RecognitionClass | undefined => {
  const found =
    scope === undefined
      ? undefined
      : ((scope as Record<string, unknown>)["SpeechRecognition"] ??
        (scope as Record<string, unknown>)["webkitSpeechRecognition"])
  return typeof found === "function" ? (found as unknown as RecognitionClass) : undefined
}

/** Only recognition that says it runs here counts: the default may send the audio to a server. */
export const speechSupport = async (
  api: RecognitionClass | undefined,
  lang: string,
): Promise<SpeechSupport> => {
  if (api?.available === undefined) return "unavailable"
  try {
    const state = await api.available({ langs: [lang], processLocally: true })
    if (state === "available") return "ready"
    if (state === "downloading") return "installing"
    return state === "downloadable" && api.install !== undefined ? "installable" : "unavailable"
  } catch {
    return "unavailable"
  }
}

export const transcriptOf = (event: SpeechResultEvent): string => {
  const parts: Array<string> = []
  for (let index = 0; index < event.results.length; index++) {
    const text = event.results[index]?.[0]?.transcript.trim() ?? ""
    if (text !== "") parts.push(text)
  }
  return parts.join(" ")
}

const PROBLEMS: Readonly<Record<string, string>> = {
  "not-allowed": "Humanity may not use the microphone. Allow it in the system or browser settings.",
  "service-not-allowed": "This browser doesn't allow speech recognition on this device.",
  "audio-capture": "No microphone was found.",
  "language-not-supported": "This language can't be recognized on this device.",
  "no-speech": "Nothing was heard.",
  network: "Recognition on this device is not available.",
}

export const speechProblem = (error: string): string | undefined =>
  error === "aborted" ? undefined : (PROBLEMS[error] ?? "Dictation stopped unexpectedly.")

export interface Dictation {
  /** Ends the recording and keeps what was heard. */
  readonly stop: () => void
  /** Ends the recording and drops what was heard. */
  readonly cancel: () => void
}

export const startDictation = (
  api: RecognitionClass,
  lang: string,
  on: {
    readonly heard: (text: string) => void
    readonly done: (text: string | undefined, problem: string | undefined) => void
  },
): Dictation => {
  const recognition = new api()
  recognition.lang = lang
  recognition.continuous = true
  recognition.interimResults = true
  recognition.processLocally = true
  let text = ""
  let problem: string | undefined
  let over = false
  const finish = (result: string | undefined) => {
    if (over) return
    over = true
    recognition.onresult = null
    recognition.onerror = null
    recognition.onend = null
    on.done(result, problem)
  }
  const kept = () => (text === "" ? undefined : text)
  recognition.onresult = (event) => {
    text = transcriptOf(event)
    on.heard(text)
  }
  recognition.onerror = ({ error }) => {
    problem = speechProblem(error)
  }
  recognition.onend = () => finish(kept())
  try {
    recognition.start()
  } catch {
    problem = "Dictation could not start."
    finish(undefined)
  }
  return {
    stop: () => {
      if (!over) recognition.stop()
    },
    cancel: () => {
      if (over) return
      problem = undefined
      finish(undefined)
      recognition.abort()
    },
  }
}

/** The draft with the dictated words where the caret was. */
export const withDictation = (
  draft: string,
  caret: number,
  dictated: string,
): { readonly text: string; readonly caret: number } => {
  const before = draft.slice(0, caret)
  const after = draft.slice(caret)
  const lead = before === "" || /\s$/.test(before) ? "" : " "
  const tail = after === "" || /^\s/.test(after) ? "" : " "
  const head = `${before}${lead}${dictated}`
  return { text: `${head}${tail}${after}`, caret: head.length }
}
