export const SPEECH_RATE = 16_000

const NOTHING_LEFT = 1e-9

export class Resampler {
  readonly #ratio: number
  #room: number
  #sum = 0

  constructor(inputRate: number) {
    this.#ratio = inputRate / SPEECH_RATE
    this.#room = this.#ratio
  }

  push(input: Float32Array): Array<number> {
    const output: Array<number> = []
    for (const sample of input) {
      let left = 1
      while (left > NOTHING_LEFT) {
        const taken = Math.min(left, this.#room)
        this.#sum += sample * taken
        this.#room -= taken
        left -= taken
        if (this.#room > NOTHING_LEFT) continue
        output.push(this.#sum / this.#ratio)
        this.#sum = 0
        this.#room = this.#ratio
      }
    }
    return output
  }
}
