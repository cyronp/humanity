import { createEngine, type SpeechEngine, type SpeechSession } from "./engine.ts"
import type { FromRecognizer, SpeechFiles, ToRecognizer } from "./recognizer.ts"

let engine: SpeechEngine | undefined
let vad: Uint8Array | undefined
let loaded: string | undefined
let session: SpeechSession | undefined

const say = (message: FromRecognizer) => postMessage(message)

const fetchFile = async (url: string, token: string): Promise<Response> => {
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
  })
  if (!response.ok) throw new Error(`${url}: ${response.status}`)
  return response
}

const unpacked = async (url: string, token: string): Promise<Uint8Array> => {
  const { body } = await fetchFile(url, token)
  if (body === null) throw new Error(`${url} is empty`)
  const plain = body.pipeThrough(new DecompressionStream("gzip"))
  return new Uint8Array(await new Response(plain).arrayBuffer())
}

const fastestEngine = async (files: SpeechFiles, token: string): Promise<SpeechEngine> => {
  const relaxed = await (await fetchFile(files.fastEngine, token)).arrayBuffer()
  if (WebAssembly.validate(relaxed)) return createEngine(relaxed)
  return createEngine(await (await fetchFile(files.engine, token)).arrayBuffer())
}

const prepare = async (files: SpeechFiles, token: string): Promise<SpeechEngine> => {
  engine ??= await fastestEngine(files, token)
  vad ??= await unpacked(files.vad, token)
  if (loaded !== files.model) {
    loaded = undefined
    engine.load(await unpacked(files.model, token), vad)
    loaded = files.model
  }
  return engine
}

const drop = () => {
  session?.free()
  session = undefined
}

const answer = async (message: ToRecognizer): Promise<void> => {
  const { run } = message
  switch (message.type) {
    case "start": {
      if (session !== undefined) {
        say({ type: "heard", run, events: session.finish() })
        drop()
      }
      session = (await prepare(message.files, message.token)).listen(message.language)
      return
    }
    case "audio": {
      const events = session?.push(message.samples) ?? []
      if (events.length > 0) say({ type: "heard", run, events })
      return
    }
    case "finish": {
      const events = session?.finish() ?? []
      drop()
      say({ type: "finished", run, events })
      return
    }
    case "cancel":
      return drop()
  }
}

let inOrder: Promise<void> = Promise.resolve()
let failedRun: number | undefined

addEventListener("message", ({ data }: MessageEvent<ToRecognizer>) => {
  inOrder = inOrder.then(async () => {
    if (data.run === failedRun) return
    try {
      await answer(data)
    } catch (error) {
      failedRun = data.run
      session = undefined
      say({ type: "failed", run: data.run, reason: String(error) })
    }
  })
})
