import { SPEECH_LANGUAGES, type SpeechLanguage } from "@humanity/contracts"
import { describe, expect, it } from "vitest"
import { type DictationProblem, startDictation } from "../src/features/voice/dictation.ts"
import {
  choosing,
  dictationLanguages,
  RECENT_LANGUAGES,
  speechLanguage,
} from "../src/features/voice/languages.ts"
import { barLevels } from "../src/features/voice/levels.ts"
import { microphoneProblem, microphonesOf } from "../src/features/voice/microphone.ts"
import type { RecognitionEvents } from "../src/features/voice/recognizer.ts"
import { Resampler, SPEECH_RATE } from "../src/features/voice/resample.ts"
import {
  EMPTY_TRANSCRIPT,
  finishedText,
  hear,
  type SpeechEvent,
  spokenText,
  spokenWords,
  withDictation,
} from "../src/features/voice/transcript.ts"
import { parseUiPreferences } from "../src/lib/uiPreferences.ts"

const words = (text: string, from = 0) =>
  text.split(" ").map((word, index) => ({ text: word, start: from + index, end: from + index + 1 }))
const commit = (text: string): SpeechEvent => ({ type: "commit", words: words(text) })
const partial = (open: string, tail = ""): SpeechEvent => ({
  type: "partial",
  open: words(open),
  tail: tail === "" ? [] : words(tail, open.split(" ").length),
})

describe("transcript", () => {
  it("settles finished sentences and the older words of an open one", () => {
    const heard = hear(EMPTY_TRANSCRIPT, [commit("Fix it."), partial("Then run the", "tests")])
    expect(spokenWords(heard)).toEqual([
      { text: "Fix", settled: true },
      { text: " it.", settled: true },
      { text: " Then", settled: true },
      { text: " run", settled: true },
      { text: " the", settled: false },
      { text: " tests", settled: false },
    ])
  })

  it("replaces what was still open with what it turned out to be", () => {
    const first = hear(EMPTY_TRANSCRIPT, [partial("Adjust the")])
    const second = hear(first, [partial("Add a date")])
    expect(spokenText(spokenWords(second))).toBe("Add a date")
    expect(spokenText(spokenWords(hear(second, [commit("Add a date picker.")])))).toBe(
      "Add a date picker.",
    )
  })

  it("puts no space before a word that joins the last one", () => {
    const joined: SpeechEvent = {
      type: "commit",
      words: [
        { text: "你", start: 0, end: 1 },
        { text: "好", start: 1, end: 2, join: true },
      ],
    }
    expect(finishedText(hear(EMPTY_TRANSCRIPT, [joined]))).toBe("你好")
  })

  it("drops the dots of a sentence that was cut off", () => {
    expect(finishedText(hear(EMPTY_TRANSCRIPT, [commit("Open a pull...")]))).toBe("Open a pull")
    expect(finishedText(hear(EMPTY_TRANSCRIPT, [commit("Done.")]))).toBe("Done.")
    const switched = hear(EMPTY_TRANSCRIPT, [commit("Open a pull..."), commit("Agora sim.")])
    expect(finishedText(switched)).toBe("Open a pull Agora sim.")
  })
})

describe("withDictation", () => {
  it("puts the words at the caret, with spaces where they are missing", () => {
    expect(withDictation("Fix the now", 7, "date picker")).toEqual({
      text: "Fix the date picker now",
      start: 8,
      caret: 19,
    })
    expect(withDictation("", 0, "Hello").text).toBe("Hello")
    expect(withDictation("Fix", 3, "it").text).toBe("Fix it")
  })

  it("leaves the draft alone while nothing was heard", () => {
    expect(withDictation("Fix", 3, "")).toEqual({ text: "Fix", start: 3, caret: 3 })
  })
})

describe("Resampler", () => {
  it.each([48_000, 44_100, 16_000, 8_000])("keeps length and level from %i Hz", (rate) => {
    const resampler = new Resampler(rate)
    const output: Array<number> = []
    for (let block = 0; block < rate / 100; block++) {
      output.push(...resampler.push(new Float32Array(100).fill(0.5)))
    }
    expect(Math.abs(output.length - SPEECH_RATE)).toBeLessThanOrEqual(2)
    for (const sample of output) expect(sample).toBeCloseTo(0.5, 5)
  })
})

describe("barLevels", () => {
  it("is flat in silence and symmetric around the lowest tones", () => {
    expect(barLevels(new Uint8Array(1024), 23, 9)).toEqual(Array(9).fill(0))
    const low = new Uint8Array(1024)
    low.fill(255, 0, 12)
    const levels = barLevels(low, 23, 9)
    expect(levels).toEqual([...levels].reverse())
    expect(levels[4]).toBe(1)
    expect(levels[0]).toBe(0)
  })
})

describe("dictation languages", () => {
  const codes = (chosen: ReadonlyArray<string>, browser: ReadonlyArray<string>) =>
    dictationLanguages(chosen, browser).map(({ code }) => code)

  it("starts from what the browser speaks and always offers English", () => {
    expect(codes([], ["pt-BR", "pt"])).toEqual(["pt", "en"])
    expect(codes([], ["en-US"])).toEqual(["en"])
    expect(codes([], ["zh-TW", "nb-NO"])).toEqual(["zh-Hant", "no-Bokmål", "en"])
    expect(codes([], ["tlh"])).toEqual(["en"])
  })

  it("puts the last choice first and forgets the oldest", () => {
    expect(codes(["de"], ["pt-BR"])).toEqual(["de", "pt", "en"])
    expect(choosing("pt", ["en", "pt"])).toEqual(["pt", "en"])
    const many = SPEECH_LANGUAGES.slice(0, 9).map(({ code }) => code)
    expect(choosing("pt", many)).toHaveLength(RECENT_LANGUAGES)
    expect(codes(["gone", "fr"], [])).toEqual(["fr", "en"])
  })

  it("is remembered with the microphone", () => {
    const saved = JSON.stringify({ dictationLanguages: ["pt", 4], microphone: "usb" })
    expect(parseUiPreferences(saved)).toMatchObject({
      dictationLanguages: ["pt"],
      microphone: "usb",
    })
  })
})

describe("microphones", () => {
  it("lists real inputs by a readable name", () => {
    const device = (kind: MediaDeviceKind, deviceId: string, label: string) => ({
      kind,
      deviceId,
      label,
    })
    expect(
      microphonesOf([
        device("audioinput", "default", "Default - Headset"),
        device("audioinput", "a", "Headset (046d:0a8f)"),
        device("audioinput", "b", ""),
        device("audiooutput", "c", "Speakers"),
      ]),
    ).toEqual([{ id: "a", name: "Headset" }])
  })

  it("says why one can't be used", () => {
    expect(microphoneProblem(new DOMException("", "NotFoundError"))).toBe("None was found.")
    expect(microphoneProblem("odd")).toBe("It could not be started.")
  })
})

describe("startDictation", () => {
  const begin = () => {
    const sent: Array<string> = []
    const opened: Array<{ id: string; closed: boolean; say: () => void; unplug: () => void }> = []
    const done: Array<readonly [string, DictationProblem | undefined]> = []
    let answer: RecognitionEvents | undefined
    let refuse: unknown
    const english = speechLanguage("en")!
    const start = () =>
      startDictation(
        { language: english, microphone: "" },
        {
          listening: () => {},
          heard: () => {},
          finishing: () => void sent.push("finishing"),
          done: (text, problem) => void done.push([text, problem]),
        },
        {
          open: (id, on) => {
            if (refuse !== undefined) return Promise.reject(refuse as Error)
            const microphone = {
              id,
              closed: false,
              say: () => on.audio(new Float32Array(1)),
              unplug: on.unplugged,
            }
            opened.push(microphone)
            return Promise.resolve({
              analyser: {} as AnalyserNode,
              close: () => {
                microphone.closed = true
              },
            })
          },
          recognize: (on) => {
            answer = on
            return {
              listen: ({ code }: SpeechLanguage) => void sent.push(`listen ${code}`),
              hear: () => void sent.push("audio"),
              finish: () => void sent.push("finish"),
              cancel: () => void sent.push("cancel"),
            }
          },
        },
      )
    return {
      start,
      sent,
      opened,
      done,
      answer: () => answer!,
      refuse: (error: unknown) => {
        refuse = error
      },
    }
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve))

  it("closes the microphone at once and hands over the last words when they are ready", async () => {
    const { start, sent, opened, done, answer } = begin()
    const dictation = start()
    await settle()
    opened[0]!.say()
    dictation.stop()
    dictation.stop()
    opened[0]!.say()
    expect(opened[0]!.closed).toBe(true)
    expect(done).toEqual([])
    answer().finished([commit("Add a range picker.")])
    expect(sent).toEqual(["listen en", "audio", "finishing", "finish"])
    expect(done).toEqual([["Add a range picker.", undefined]])
  })

  it("drops everything when cancelled, once", async () => {
    const { start, opened, done, answer } = begin()
    const dictation = start()
    await settle()
    answer().heard([commit("Never mind.")])
    dictation.cancel()
    dictation.stop()
    expect(opened[0]!.closed).toBe(true)
    expect(done).toEqual([["", undefined]])
  })

  it("changes the language and the microphone while it listens", async () => {
    const { start, sent, opened } = begin()
    const dictation = start()
    await settle()
    dictation.speak(speechLanguage("pt")!)
    dictation.listenOn("usb")
    await settle()
    opened[0]!.say()
    opened[1]!.say()
    expect(opened.map(({ id, closed }) => [id, closed])).toEqual([
      ["", true],
      ["usb", false],
    ])
    expect(sent).toEqual(["listen en", "listen pt", "audio"])
    dictation.cancel()
  })

  it("keeps what it heard when the microphone or the engine goes away", async () => {
    const unplugged = begin()
    unplugged.start()
    await settle()
    unplugged.opened[0]!.unplug()
    expect(unplugged.sent.at(-1)).toBe("finish")

    const broken = begin()
    broken.start()
    await settle()
    broken.answer().heard([commit("Half of it.")])
    broken.answer().failed()
    expect(broken.done[0]?.[0]).toBe("Half of it.")
    expect(broken.done[0]?.[1]?.title).toBe("Voice input stopped.")
  })

  it("says why the microphone was refused", async () => {
    const { start, done, refuse } = begin()
    refuse(new DOMException("", "NotAllowedError"))
    start()
    await settle()
    expect(done[0]?.[1]?.detail).toContain("Allow it")
  })
})
