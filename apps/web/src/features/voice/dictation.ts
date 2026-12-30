import type { SpeechLanguage } from "@humanity/contracts"
import { type Microphone, microphoneProblem, openMicrophone } from "./microphone.ts"
import { startRecognition } from "./recognizer.ts"
import { EMPTY_TRANSCRIPT, finishedText, hear, spokenWords, type SpokenWord } from "./transcript.ts"

export interface DictationProblem {
  readonly title: string
  readonly detail: string
}

export interface Dictation {
  readonly stop: () => void
  readonly cancel: () => void
  readonly speak: (language: SpeechLanguage) => void
  readonly listenOn: (microphone: string) => void
}

export interface DictationEvents {
  readonly listening: (analyser: AnalyserNode) => void
  readonly heard: (words: ReadonlyArray<SpokenWord>) => void
  readonly finishing: () => void
  readonly done: (text: string, problem: DictationProblem | undefined) => void
}

const ENGINE_FAILED: DictationProblem = {
  title: "Voice input stopped.",
  detail: "Speech could not be recognized. Try again.",
}

let running: { readonly keep: () => void } | undefined

export const startDictation = (
  { language, microphone }: { readonly language: SpeechLanguage; readonly microphone: string },
  on: DictationEvents,
  { open, recognize } = { open: openMicrophone, recognize: startRecognition },
): Dictation => {
  running?.keep()
  let transcript = EMPTY_TRANSCRIPT
  let input: Microphone | undefined
  let opening = 0
  let phase: "listening" | "finishing" | "over" = "listening"

  const mute = () => {
    opening += 1
    input?.close()
    input = undefined
  }
  const end = (text: string, problem?: DictationProblem) => {
    if (phase === "over") return
    phase = "over"
    mute()
    if (running === self) running = undefined
    on.done(text, problem)
  }

  const recognition = recognize({
    heard: (events) => {
      transcript = hear(transcript, events)
      on.heard(spokenWords(transcript))
    },
    finished: (events) => {
      transcript = hear(transcript, events)
      end(finishedText(transcript))
    },
    failed: () => end(finishedText(transcript), ENGINE_FAILED),
  })

  const stop = () => {
    if (phase !== "listening") return
    phase = "finishing"
    mute()
    on.finishing()
    recognition.finish()
  }

  const listenOn = (id: string) => {
    if (phase !== "listening") return
    mute()
    const mine = opening
    void open(id, {
      audio: (samples) => {
        if (mine === opening) recognition.hear(samples)
      },
      unplugged: () => {
        if (mine === opening) stop()
      },
    }).then(
      (opened) => {
        if (mine !== opening) return opened.close()
        input = opened
        on.listening(opened.analyser)
      },
      (error: unknown) => {
        if (mine !== opening) return
        recognition.cancel()
        end(finishedText(transcript), {
          title: "The microphone is not available.",
          detail: microphoneProblem(error),
        })
      },
    )
  }

  const self = {
    keep: () => {
      recognition.cancel()
      end(finishedText(transcript))
    },
  }
  const dictation: Dictation = {
    stop,
    cancel: () => {
      if (phase === "over") return
      recognition.cancel()
      end("")
    },
    speak: (next) => {
      if (phase === "listening") recognition.listen(next)
    },
    listenOn,
  }
  running = self
  recognition.listen(language)
  listenOn(microphone)
  return dictation
}
