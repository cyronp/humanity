import type { SpeechLanguage } from "@humanity/contracts"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { type Dictation, type DictationProblem, startDictation } from "./dictation.ts"
import type { SpokenWord } from "./transcript.ts"
import { useVoiceOptions } from "./useVoiceOptions.ts"

const NOTHING: ReadonlyArray<SpokenWord> = []

export const useDictation = () => {
  const options = useVoiceOptions()
  const { language, isInstalled, downloading } = options
  const [phase, setPhase] = useState<"idle" | "listening" | "finishing">("idle")
  const [words, setWords] = useState(NOTHING)
  const [analyser, setAnalyser] = useState<AnalyserNode>()
  const [problem, setProblem] = useState<DictationProblem>()
  const [offering, setOffering] = useState(false)
  const running = useRef<Dictation | undefined>(undefined)
  const ended = useRef<Array<(text: string) => void>>([])

  const stopKeeping = useEffectEvent(() => running.current?.stop())
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") stopKeeping()
    }
    const leave = () => running.current?.cancel()
    window.addEventListener("pagehide", leave)
    document.addEventListener("visibilitychange", hidden)
    return () => {
      window.removeEventListener("pagehide", leave)
      document.removeEventListener("visibilitychange", hidden)
      leave()
    }
  }, [])

  const download = (wanted: SpeechLanguage) => {
    setOffering(false)
    options.download(wanted)
  }

  const start = (done: (text: string) => void) => {
    if (running.current !== undefined || downloading) return
    setProblem(undefined)
    if (!isInstalled(language)) return setOffering(true)
    setWords(NOTHING)
    setPhase("listening")
    running.current = startDictation(
      { language, microphone: options.microphone, voiceModel: options.voiceModel },
      {
        listening: setAnalyser,
        heard: setWords,
        finishing: () => setPhase("finishing"),
        done: (text, failure) => {
          running.current = undefined
          setPhase("idle")
          setAnalyser(undefined)
          setWords(NOTHING)
          setProblem(failure)
          done(text)
          for (const tell of ended.current.splice(0)) tell(text)
        },
      },
    )
  }

  const chooseLanguage = (next: SpeechLanguage) => {
    options.setLanguage(next)
    setProblem(undefined)
    if (isInstalled(next)) {
      setOffering(false)
      return running.current?.speak(next)
    }
    running.current?.stop()
    download(next)
  }

  const chooseMicrophone = (id: string) => {
    options.setMicrophone(id)
    running.current?.listenOn(id)
  }

  return {
    ...options,
    active: phase !== "idle",
    listening: phase === "listening",
    words,
    analyser,
    problem,
    offering: offering && !isInstalled(language),
    start,
    stop: () => running.current?.stop(),
    cancel: () => running.current?.cancel(),
    finish: (): Promise<string> =>
      new Promise((resolve) => {
        if (running.current === undefined) return resolve("")
        ended.current.push(resolve)
        running.current.stop()
      }),
    chooseLanguage,
    chooseMicrophone,
    download: () => download(language),
    dismiss: () => {
      setProblem(undefined)
      setOffering(false)
      if (!downloading) options.forgetDownload()
    },
  }
}

export type Voice = ReturnType<typeof useDictation>
