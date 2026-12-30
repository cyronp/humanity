import type { SpeechEvent } from "./transcript.ts"

interface Exports {
  readonly memory: WebAssembly.Memory
  readonly tinyasr_alloc: (bytes: number) => number
  readonly tinyasr_dealloc: (pointer: number, bytes: number) => void
  readonly tinyasr_clock: () => number
  readonly tinyasr_load: (
    model: number,
    modelBytes: number,
    vad: number,
    vadBytes: number,
    error: number,
    errorBytes: number,
  ) => number
  readonly tinyasr_free: (models: number) => void
  readonly tinyasr_session_new: (
    models: number,
    language: number,
    clock: number,
    beam: number,
    lowCpu: number,
    error: number,
    errorBytes: number,
  ) => number
  readonly tinyasr_session_push: (session: number, samples: number, count: number) => number
  readonly tinyasr_session_finish: (session: number) => number
  readonly tinyasr_session_free: (session: number) => void
}

export interface SpeechSession {
  readonly push: (samples: Float32Array) => ReadonlyArray<SpeechEvent>
  readonly finish: () => ReadonlyArray<SpeechEvent>
  readonly free: () => void
}

export interface SpeechEngine {
  readonly load: (model: Uint8Array, vad: Uint8Array) => void
  readonly listen: (language: string) => SpeechSession
}

const GREEDY = 1
const ERROR_BYTES = 512

export const createEngine = (wasm: BufferSource): SpeechEngine => {
  const instance = new WebAssembly.Instance(new WebAssembly.Module(wasm), {
    env: { now: () => performance.now() / 1000 },
  })
  const engine = instance.exports as unknown as Exports
  let models = 0

  const bytes = () => new Uint8Array(engine.memory.buffer)
  const read = (pointer: number): string => {
    if (pointer === 0) return ""
    const memory = bytes()
    return new TextDecoder().decode(memory.slice(pointer, memory.indexOf(0, pointer)))
  }
  const events = (pointer: number) =>
    JSON.parse(read(pointer) || "[]") as ReadonlyArray<SpeechEvent>
  const lend = <A>(data: Uint8Array, run: (pointer: number) => A): A => {
    const pointer = engine.tinyasr_alloc(data.byteLength)
    try {
      bytes().set(data, pointer)
      return run(pointer)
    } finally {
      engine.tinyasr_dealloc(pointer, data.byteLength)
    }
  }
  const create = (make: (error: number) => number): number =>
    lend(new Uint8Array(ERROR_BYTES), (error) => {
      const made = make(error)
      if (made === 0) throw new Error(read(error) || "The speech engine could not start.")
      return made
    })

  return {
    load: (model, vad) => {
      engine.tinyasr_free(models)
      models = 0
      models = lend(model, (modelAt) =>
        lend(vad, (vadAt) =>
          create((error) =>
            engine.tinyasr_load(
              modelAt,
              model.byteLength,
              vadAt,
              vad.byteLength,
              error,
              ERROR_BYTES,
            ),
          ),
        ),
      )
    },
    listen: (language) => {
      const session = lend(new TextEncoder().encode(`${language}\0`), (code) =>
        create((error) =>
          engine.tinyasr_session_new(
            models,
            code,
            engine.tinyasr_clock(),
            GREEDY,
            0,
            error,
            ERROR_BYTES,
          ),
        ),
      )
      return {
        push: (samples) =>
          lend(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), (at) =>
            events(engine.tinyasr_session_push(session, at, samples.length)),
          ),
        finish: () => events(engine.tinyasr_session_finish(session)),
        free: () => engine.tinyasr_session_free(session),
      }
    },
  }
}
