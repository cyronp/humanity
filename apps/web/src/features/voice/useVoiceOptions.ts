import { useAtom, useAtomValue } from "@effect/atom-react"
import { SPEECH_MODELS, type SpeechLanguage } from "@humanity/contracts"
import { AsyncResult, Atom } from "effect/reactivity"
import { useEffect, useState } from "react"
import { describeCause } from "@/lib/errors"
import { useUiPreferences } from "@/lib/uiPreferences"
import { choosing, dictationLanguages } from "./languages.ts"
import { listMicrophones, type MicrophoneChoice } from "./microphone.ts"
import { installedModelsAtom, installModelAtom } from "./models.ts"

export const useVoiceOptions = () => {
  const [preferences, setPreferences] = useUiPreferences()
  const installedResult = useAtomValue(installedModelsAtom)
  const [download, install] = useAtom(installModelAtom)
  const languages = dictationLanguages(preferences.dictationLanguages, navigator.languages)
  const [language] = languages
  const installed = AsyncResult.isSuccess(installedResult) ? installedResult.value : undefined
  const downloading = download.waiting
  const received =
    downloading && AsyncResult.isSuccess(download) && download.value.model === language.model
      ? download.value
      : undefined

  return {
    ready: installed !== undefined,
    language,
    languages,
    microphone: preferences.microphone,
    bytes: SPEECH_MODELS[language.model].bytes,
    isInstalled: ({ model }: SpeechLanguage) => installed?.includes(model) === true,
    setLanguage: ({ code }: SpeechLanguage) =>
      setPreferences({ dictationLanguages: choosing(code, preferences.dictationLanguages) }),
    setMicrophone: (microphone: string) => setPreferences({ microphone }),
    downloading,
    downloadedPercent:
      received === undefined || received.totalBytes === 0
        ? undefined
        : Math.floor((received.receivedBytes / received.totalBytes) * 100),
    downloadError:
      !downloading && AsyncResult.isFailure(download) ? describeCause(download.cause) : undefined,
    download: ({ model }: SpeechLanguage) => install(model),
    cancelDownload: () => install(Atom.Interrupt),
    forgetDownload: () => install(Atom.Reset),
  }
}

export const useMicrophones = (): ReadonlyArray<MicrophoneChoice> => {
  const [microphones, setMicrophones] = useState<ReadonlyArray<MicrophoneChoice>>([])
  useEffect(() => {
    let current = true
    void listMicrophones().then((found) => {
      if (current) setMicrophones(found)
    })
    return () => {
      current = false
    }
  }, [])
  return microphones
}
