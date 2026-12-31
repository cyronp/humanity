import {
  SPEECH_TRANSCRIBE_PATH,
  type SpeechLanguage,
  TINYASR_VOICE_MODEL_ID,
} from "@humanity/contracts"
import { readToken } from "@/lib/token"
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

const concatPcm = (chunks: ReadonlyArray<Float32Array>): Float32Array => {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const out = new Float32Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

const transcribeServer = async (
  modelId: string,
  language: string,
  pcm: Float32Array,
  signal: AbortSignal,
): Promise<string> => {
  if (pcm.length === 0) return ""
  const token = readToken() ?? ""
  const query = new URLSearchParams({ model: modelId, language })
  const body = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  const response = await fetch(`${SPEECH_TRANSCRIBE_PATH}?${query.toString()}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/octet-stream",
    },
    body: new Uint8Array(body),
    signal,
  })
  const data = (await response.json().catch(() => ({}))) as {
    readonly text?: string
    readonly error?: string
  }
  if (!response.ok) {
    throw new Error(data.error ?? `Transcription failed (${response.status}).`)
  }
  return (data.text ?? "").trim()
}

export const startDictation = (
  {
    language,
    microphone,
    voiceModel = TINYASR_VOICE_MODEL_ID,
  }: {
    readonly language: SpeechLanguage
    readonly microphone: string
    readonly voiceModel?: string | undefined
  },
  on: DictationEvents,
  { open, recognize } = { open: openMicrophone, recognize: startRecognition },
): Dictation => {
  running?.keep()
  let transcript = EMPTY_TRANSCRIPT
  let input: Microphone | undefined
  let opening = 0
  let phase: "listening" | "finishing" | "over" = "listening"
  let currentLanguage = language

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

  const useNativeModel = voiceModel !== TINYASR_VOICE_MODEL_ID

  if (useNativeModel) {
    const chunks: Array<Float32Array> = []
    const controller = new AbortController()

    const stop = () => {
      if (phase !== "listening") return
      phase = "finishing"
      mute()
      on.finishing()
      const pcm = concatPcm(chunks)
      chunks.length = 0
      void transcribeServer(voiceModel, currentLanguage.code, pcm, controller.signal).then(
        (text) => end(text),
        (error: unknown) => {
          if (controller.signal.aborted) return
          end("", {
            title: "Voice input stopped.",
            detail: error instanceof Error ? error.message : ENGINE_FAILED.detail,
          })
        },
      )
    }

    const listenOn = (id: string) => {
      if (phase !== "listening") return
      mute()
      const mine = opening
      void open(id, {
        audio: (samples) => {
          if (mine === opening) chunks.push(samples)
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
          controller.abort()
          end("", {
            title: "The microphone is not available.",
            detail: microphoneProblem(error),
          })
        },
      )
    }

    const self = {
      keep: () => {
        controller.abort()
        end("")
      },
    }
    const dictation: Dictation = {
      stop,
      cancel: () => {
        if (phase === "over") return
        controller.abort()
        chunks.length = 0
        end("")
      },
      speak: (next) => {
        currentLanguage = next
      },
      listenOn,
    }
    running = self
    listenOn(microphone)
    return dictation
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
