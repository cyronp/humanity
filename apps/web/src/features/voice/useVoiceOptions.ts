import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  SPEECH_MODELS,
  type SpeechLanguage,
  TINYASR_VOICE_MODEL_ID,
  voiceCatalogModelById,
} from "@humanity/contracts"
import { AsyncResult, Atom } from "effect/reactivity"
import { useEffect, useState } from "react"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { useUiPreferences } from "@/lib/uiPreferences"
import { choosing, dictationLanguages } from "./languages.ts"
import { listMicrophones, type MicrophoneChoice } from "./microphone.ts"
import {
  installedModelsAtom,
  installModelAtom,
  installVoiceModelAtom,
  removeVoiceModelAtom,
  voiceModelsStatusAtom,
} from "./models.ts"

export const useVoiceOptions = () => {
  const [preferences, setPreferences] = useUiPreferences()
  const installedResult = useAtomValue(installedModelsAtom)
  const voiceStatusResult = useAtomValue(voiceModelsStatusAtom)
  const [download, install] = useAtom(installModelAtom)
  const [voiceDownload, installVoice] = useAtom(installVoiceModelAtom)
  const removeVoiceMutation = useAtomSet(removeVoiceModelAtom, { mode: "promiseExit" })

  const languages = dictationLanguages(preferences.dictationLanguages, navigator.languages)
  const [language] = languages
  const installed = AsyncResult.isSuccess(installedResult) ? installedResult.value : undefined
  const voiceStatus = AsyncResult.isSuccess(voiceStatusResult)
    ? voiceStatusResult.value
    : undefined

  const installedVoiceModels = voiceStatus?.installed ?? []
  const nativeAvailable = voiceStatus?.nativeAvailable ?? false
  const accelerated = voiceStatus?.accelerated ?? false

  const chosenVoiceModel =
    preferences.voiceModel === TINYASR_VOICE_MODEL_ID ||
    voiceCatalogModelById(preferences.voiceModel) !== undefined
      ? preferences.voiceModel
      : TINYASR_VOICE_MODEL_ID

  const downloading = download.waiting
  const received =
    downloading && AsyncResult.isSuccess(download) && download.value.model === language.model
      ? download.value
      : undefined

  const voiceDownloading = voiceDownload.waiting
  const voiceDownloadingId =
    voiceDownloading && AsyncResult.isSuccess(voiceDownload)
      ? voiceDownload.value.modelId
      : undefined
  const voiceDownloadPercent =
    voiceDownloading &&
    AsyncResult.isSuccess(voiceDownload) &&
    voiceDownload.value.totalBytes > 0
      ? Math.floor((voiceDownload.value.receivedBytes / voiceDownload.value.totalBytes) * 100)
      : undefined

  const isVoiceModelInstalled = (modelId: string): boolean =>
    modelId === TINYASR_VOICE_MODEL_ID
      ? installed?.includes(language.model) === true
      : installedVoiceModels.includes(modelId)

  const selectedCatalogModel = voiceCatalogModelById(chosenVoiceModel)

  return {
    ready: installed !== undefined,
    language,
    languages,
    microphone: preferences.microphone,
    voiceModel: chosenVoiceModel,
    voiceModelName: selectedCatalogModel?.name ?? "TinyASR (Built-in)",
    bytes:
      selectedCatalogModel !== undefined
        ? selectedCatalogModel.size
        : SPEECH_MODELS[language.model].bytes,
    nativeAvailable,
    accelerated,
    installedVoiceModels,
    isInstalled: ({ model }: SpeechLanguage) =>
      chosenVoiceModel === TINYASR_VOICE_MODEL_ID
        ? installed?.includes(model) === true
        : installedVoiceModels.includes(chosenVoiceModel),
    isTinyAsrInstalled: ({ model }: SpeechLanguage) => installed?.includes(model) === true,
    isVoiceModelInstalled,
    setLanguage: ({ code }: SpeechLanguage) =>
      setPreferences({ dictationLanguages: choosing(code, preferences.dictationLanguages) }),
    setMicrophone: (microphone: string) => setPreferences({ microphone }),
    setVoiceModel: (voiceModel: string) => setPreferences({ voiceModel }),
    downloading: downloading || voiceDownloading,
    downloadedPercent:
      chosenVoiceModel === TINYASR_VOICE_MODEL_ID
        ? received === undefined || received.totalBytes === 0
          ? undefined
          : Math.floor((received.receivedBytes / received.totalBytes) * 100)
        : voiceDownloadPercent,
    downloadError:
      !downloading && AsyncResult.isFailure(download)
        ? describeCause(download.cause)
        : !voiceDownloading && AsyncResult.isFailure(voiceDownload)
          ? describeCause(voiceDownload.cause)
          : undefined,
    download: ({ model }: SpeechLanguage) =>
      chosenVoiceModel === TINYASR_VOICE_MODEL_ID ? install(model) : installVoice(chosenVoiceModel),
    downloadTinyAsr: ({ model }: SpeechLanguage) => install(model),
    cancelDownload: () => {
      install(Atom.Interrupt)
      installVoice(Atom.Interrupt)
    },
    forgetDownload: () => {
      install(Atom.Reset)
      installVoice(Atom.Reset)
    },
    voiceDownloading,
    voiceDownloadingId,
    voiceDownloadPercent,
    voiceDownloadError:
      !voiceDownloading && AsyncResult.isFailure(voiceDownload)
        ? describeCause(voiceDownload.cause)
        : undefined,
    downloadVoiceModel: (modelId: string) => installVoice(modelId),
    cancelVoiceModelDownload: () => installVoice(Atom.Interrupt),
    forgetVoiceModelDownload: () => installVoice(Atom.Reset),
    removeVoiceModel: (modelId: string) =>
      removeVoiceMutation({ payload: { modelId }, reactivityKeys: [keys.speech] }),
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
