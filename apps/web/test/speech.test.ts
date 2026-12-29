import { describe, expect, it } from "vitest"
import {
  type Recognition,
  type RecognitionClass,
  recognitionClass,
  speechProblem,
  speechSupport,
  startDictation,
  withDictation,
} from "../src/features/voice/speech.ts"

const engine = (available?: () => Promise<string>, install?: () => Promise<boolean>) => {
  const made: Array<Recognition> = []
  class Fake {
    lang = ""
    continuous = false
    interimResults = false
    processLocally = false
    onresult: Recognition["onresult"] = null
    onerror: Recognition["onerror"] = null
    onend: Recognition["onend"] = null
    constructor() {
      made.push(this)
    }
    start() {}
    stop() {
      this.onend?.()
    }
    abort() {
      this.onend?.()
    }
  }
  return { api: Object.assign(Fake, { available, install }) as unknown as RecognitionClass, made }
}

const heard = (...texts: ReadonlyArray<string>) => ({
  results: Object.assign(
    texts.map((transcript) => Object.assign([{ transcript }], { isFinal: true })),
  ),
})

describe("speech support", () => {
  it("is found under either name", () => {
    const { api } = engine()
    expect(recognitionClass({ webkitSpeechRecognition: api })).toBe(api)
    expect(recognitionClass({})).toBeUndefined()
  })

  it("refuses recognition that can't say it stays on this device", async () => {
    expect(await speechSupport(undefined, "en-US")).toBe("unavailable")
    expect(await speechSupport(engine().api, "en-US")).toBe("unavailable")
    const broken = engine(() => Promise.reject(new Error("no")))
    expect(await speechSupport(broken.api, "en-US")).toBe("unavailable")
  })

  it("tells what is ready from what needs a download", async () => {
    const ready = engine(() => Promise.resolve("available"))
    expect(await speechSupport(ready.api, "en-US")).toBe("ready")
    const later = engine(
      () => Promise.resolve("downloadable"),
      () => Promise.resolve(true),
    )
    expect(await speechSupport(later.api, "en-US")).toBe("installable")
  })
})

describe("dictation", () => {
  const start = () => {
    const { api, made } = engine()
    const done: Array<readonly [string | undefined, string | undefined]> = []
    const dictation = startDictation(api, "en-US", {
      heard: () => {},
      done: (text, problem) => void done.push([text, problem]),
    })
    return { dictation, done, recognition: made[0]! }
  }

  it("runs on this device and hands over what it heard when stopped", () => {
    const { dictation, done, recognition } = start()
    expect(recognition.processLocally).toBe(true)
    recognition.onresult?.(heard("add a", " range picker "))
    dictation.stop()
    expect(done).toEqual([["add a range picker", undefined]])
  })

  it("drops everything when cancelled, once", () => {
    const { dictation, done, recognition } = start()
    recognition.onresult?.(heard("never mind"))
    dictation.cancel()
    dictation.stop()
    expect(done).toEqual([[undefined, undefined]])
  })

  it("keeps what it heard before an error", () => {
    const { done, recognition } = start()
    recognition.onresult?.(heard("half"))
    recognition.onerror?.({ error: "audio-capture" })
    recognition.onend?.()
    expect(done).toEqual([["half", "No microphone was found."]])
    expect(speechProblem("aborted")).toBeUndefined()
  })
})

describe("withDictation", () => {
  it("puts the words at the caret, with spaces where they are missing", () => {
    expect(withDictation("Fix the now", 7, "date picker")).toEqual({
      text: "Fix the date picker now",
      caret: 19,
    })
    expect(withDictation("", 0, "Hello").text).toBe("Hello")
    expect(withDictation("Fix", 3, "it").text).toBe("Fix it")
  })
})
