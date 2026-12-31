import { availableParallelism } from "node:os"
import type * as TranscribeCpp from "transcribe-cpp"

type TranscribeModule = typeof TranscribeCpp
type LoadedModel = Awaited<ReturnType<TranscribeModule["TranscribeModel"]["load"]>>

export interface NativeCapabilities {
  readonly available: boolean
  readonly accelerated: boolean
}

const IDLE_UNLOAD_MS = 5 * 60_000

let modPromise: Promise<TranscribeModule | undefined> | undefined
let cachedCapabilities: NativeCapabilities | undefined
let activeModel: { readonly path: string; readonly model: LoadedModel } | undefined
let idleTimer: ReturnType<typeof setTimeout> | undefined

const loadModule = (): Promise<TranscribeModule | undefined> => {
  modPromise ??= import("transcribe-cpp").catch(() => undefined)
  return modPromise
}

const disposeLoaded = () => {
  clearTimeout(idleTimer)
  idleTimer = undefined
  if (activeModel !== undefined) {
    try {
      activeModel.model.dispose()
    } catch {
      // Ignore native dispose errors on cleanup.
    }
    activeModel = undefined
  }
}

const scheduleUnload = () => {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(disposeLoaded, IDLE_UNLOAD_MS)
  idleTimer.unref?.()
}

export const detectNativeSpeech = async (): Promise<NativeCapabilities> => {
  if (cachedCapabilities !== undefined) return cachedCapabilities
  const mod = await loadModule()
  if (mod === undefined) {
    cachedCapabilities = { available: false, accelerated: false }
    return cachedCapabilities
  }
  try {
    const backends = await mod.getAvailableBackendsAsync()
    const accelerated = backends.some(
      (device) =>
        device.deviceType === "gpu" ||
        device.deviceType === "igpu" ||
        device.deviceType === "accel",
    )
    cachedCapabilities = { available: backends.length > 0, accelerated }
  } catch {
    cachedCapabilities = { available: false, accelerated: false }
  }
  return cachedCapabilities
}

const ensureLoaded = async (mod: TranscribeModule, modelPath: string): Promise<LoadedModel> => {
  if (activeModel?.path === modelPath) {
    scheduleUnload()
    return activeModel.model
  }
  disposeLoaded()
  let model: LoadedModel
  try {
    model = await mod.TranscribeModel.load(modelPath, { backend: "auto" })
  } catch {
    model = await mod.TranscribeModel.load(modelPath, { backend: "cpu" })
  }
  activeModel = { path: modelPath, model }
  scheduleUnload()
  return model
}

export const unloadNativeModelIfMatch = (modelPath: string): void => {
  if (activeModel?.path === modelPath) disposeLoaded()
}

export const transcribeNativePcm = async (options: {
  readonly modelPath: string
  readonly pcm: Float32Array
  readonly language?: string | undefined
}): Promise<string> => {
  const mod = await loadModule()
  if (mod === undefined) {
    throw new Error("Local GGUF transcription engine (transcribe-cpp) is not available on this platform.")
  }
  const model = await ensureLoaded(mod, options.modelPath)
  const language =
    options.language !== undefined && options.language !== "" && options.language !== "auto"
      ? options.language
      : undefined
  const nThreads = Math.min(
    availableParallelism(),
    Math.max(2, Math.floor(availableParallelism() / 2)),
  )
  const session = model.createSession({ nThreads })
  try {
    const result = await session.run(options.pcm, {
      timestamps: "none",
      ...(language === undefined ? {} : { language }),
    })
    scheduleUnload()
    return result.text.trim()
  } finally {
    session.dispose()
  }
}
