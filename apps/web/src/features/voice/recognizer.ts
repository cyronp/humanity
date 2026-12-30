import {
  SPEECH_PATH,
  type SpeechFile,
  type SpeechLanguage,
  speechModelFile,
} from "@humanity/contracts"
import { readToken } from "@/lib/token"
import type { SpeechEvent } from "./transcript.ts"

export interface SpeechFiles {
  readonly fastEngine: string
  readonly engine: string
  readonly vad: string
  readonly model: string
}

export type ToRecognizer = { readonly run: number } & (
  | {
      readonly type: "start"
      readonly files: SpeechFiles
      readonly language: string
      readonly token: string
    }
  | { readonly type: "audio"; readonly samples: Float32Array }
  | { readonly type: "finish" }
  | { readonly type: "cancel" }
)

export type FromRecognizer = { readonly run: number } & (
  | { readonly type: "heard"; readonly events: ReadonlyArray<SpeechEvent> }
  | { readonly type: "finished"; readonly events: ReadonlyArray<SpeechEvent> }
  | { readonly type: "failed"; readonly reason: string }
)

export interface Recognition {
  readonly listen: (language: SpeechLanguage) => void
  readonly hear: (samples: Float32Array) => void
  readonly finish: () => void
  readonly cancel: () => void
}

export interface RecognitionEvents {
  readonly heard: (events: ReadonlyArray<SpeechEvent>) => void
  readonly finished: (events: ReadonlyArray<SpeechEvent>) => void
  readonly failed: () => void
}

const UNLOAD_AFTER_MS = 2 * 60_000

const urlOf = (file: SpeechFile) => `${SPEECH_PATH}/${file}`

let worker: Worker | undefined
let unloading: ReturnType<typeof setTimeout> | undefined
let lastRun = 0
let current: { readonly run: number; readonly on: RecognitionEvents } | undefined

const unload = () => {
  clearTimeout(unloading)
  worker?.terminate()
  worker = undefined
}

const release = () => {
  current = undefined
  clearTimeout(unloading)
  unloading = setTimeout(unload, UNLOAD_AFTER_MS)
}

const fail = () => {
  const failed = current
  release()
  unload()
  failed?.on.failed()
}

const receive = ({ data }: MessageEvent<FromRecognizer>) => {
  if (current === undefined || data.run !== current.run) return
  const { on } = current
  switch (data.type) {
    case "heard":
      return on.heard(data.events)
    case "finished":
      release()
      return on.finished(data.events)
    case "failed":
      console.error("Dictation failed:", data.reason)
      return fail()
  }
}

const awake = (): Worker => {
  clearTimeout(unloading)
  if (worker === undefined) {
    worker = new Worker(new URL("./recognizer.worker.ts", import.meta.url), { type: "module" })
    worker.addEventListener("message", receive)
    worker.addEventListener("error", fail)
  }
  return worker
}

export const startRecognition = (on: RecognitionEvents): Recognition => {
  const run = ++lastRun
  const recognizer = awake()
  current = { run, on }
  const send = (message: ToRecognizer, transfer: ReadonlyArray<Transferable> = []) =>
    recognizer.postMessage(message, [...transfer])
  return {
    listen: ({ code, model }) =>
      send({
        type: "start",
        run,
        files: {
          fastEngine: urlOf("tinyasr-relaxed.wasm"),
          engine: urlOf("tinyasr.wasm"),
          vad: urlOf("silero_vad.onnx.gz"),
          model: urlOf(speechModelFile(model)),
        },
        language: code,
        token: readToken() ?? "",
      }),
    hear: (samples) => send({ type: "audio", run, samples }, [samples.buffer]),
    finish: () => send({ type: "finish", run }),
    cancel: () => {
      if (current?.run === run) release()
      send({ type: "cancel", run })
    },
  }
}
