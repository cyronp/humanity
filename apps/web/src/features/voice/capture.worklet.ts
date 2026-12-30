import { Resampler } from "./resample.ts"

declare const sampleRate: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare const registerProcessor: (name: string, processor: typeof AudioWorkletProcessor) => void

const CHUNK_SAMPLES = 640

class SpeechCapture extends AudioWorkletProcessor {
  readonly #resampler = new Resampler(sampleRate)
  #waiting: Array<number> = []

  process(inputs: ReadonlyArray<ReadonlyArray<Float32Array>>): boolean {
    const channel = inputs[0]?.[0]
    if (channel === undefined) return true
    this.#waiting.push(...this.#resampler.push(channel))
    if (this.#waiting.length >= CHUNK_SAMPLES) {
      const chunk = Float32Array.from(this.#waiting)
      this.#waiting = []
      this.port.postMessage(chunk, [chunk.buffer])
    }
    return true
  }
}

registerProcessor("speech-capture", SpeechCapture)
