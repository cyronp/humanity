import { useCallback, useSyncExternalStore } from "react"
import { readStored, writeStored } from "./storage.ts"

export const SEND_KEYS = ["enter", "mod-enter"] as const
export type SendKey = (typeof SEND_KEYS)[number]

export const INTERFACE_SCALES = [90, 100, 110, 125] as const
export type InterfaceScale = (typeof INTERFACE_SCALES)[number]

export const FETCH_INTERVALS = [0, 1, 5, 15, 30] as const
export type FetchInterval = (typeof FETCH_INTERVALS)[number]

export const THREAD_ROWS = ["full", "minimal"] as const
export type ThreadRows = (typeof THREAD_ROWS)[number]

export const DIFF_LAYOUTS = ["unified", "split"] as const
export type DiffLayoutPreference = (typeof DIFF_LAYOUTS)[number]

export interface UiPreferences {
  readonly notifyWaiting: boolean
  readonly notifyFinished: boolean
  readonly notifyFailed: boolean
  readonly notifyChecks: boolean
  readonly notifySound: boolean
  readonly quietHours: boolean
  /** Local clock times, as 22:00. */
  readonly quietFrom: string
  readonly quietTo: string
  readonly sendKey: SendKey
  readonly expandThinking: boolean
  readonly expandToolCalls: boolean
  readonly interfaceScale: InterfaceScale
  readonly fetchMinutes: FetchInterval
  readonly threadRows: ThreadRows
  readonly diffLayout: DiffLayoutPreference
  readonly ignoreWhitespace: boolean
  readonly dictationLanguages: ReadonlyArray<string>
  readonly microphone: string
  readonly voiceModel: string
}

export const DEFAULT_UI_PREFERENCES: UiPreferences = {
  notifyWaiting: false,
  notifyFinished: false,
  notifyFailed: false,
  notifyChecks: false,
  notifySound: false,
  quietHours: false,
  quietFrom: "22:00",
  quietTo: "08:00",
  sendKey: "enter",
  expandThinking: false,
  expandToolCalls: false,
  interfaceScale: 100,
  fetchMinutes: 5,
  threadRows: "full",
  diffLayout: "unified",
  ignoreWhitespace: false,
  dictationLanguages: [],
  microphone: "",
  voiceModel: "tinyasr",
}

const STORAGE_KEY = "humanity.preferences"

const pick = <T>(value: unknown, allowed: ReadonlyArray<T>, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback

const flag = (value: unknown, fallback: boolean): boolean =>
  typeof value === "boolean" ? value : fallback

const texts = (value: unknown, fallback: ReadonlyArray<string>): ReadonlyArray<string> =>
  Array.isArray(value) ? value.filter((item) => typeof item === "string") : fallback

const clock = (value: unknown, fallback: string): string =>
  typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback

export const parseUiPreferences = (raw: string | null): UiPreferences => {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw ?? "null")
  } catch {
    parsed = null
  }
  if (typeof parsed !== "object" || parsed === null) return DEFAULT_UI_PREFERENCES
  const record = parsed as Record<string, unknown>
  const fallback = DEFAULT_UI_PREFERENCES
  return {
    notifyWaiting: flag(record["notifyWaiting"], fallback.notifyWaiting),
    notifyFinished: flag(record["notifyFinished"], fallback.notifyFinished),
    notifyFailed: flag(record["notifyFailed"], fallback.notifyFailed),
    notifyChecks: flag(record["notifyChecks"], fallback.notifyChecks),
    notifySound: flag(record["notifySound"], fallback.notifySound),
    quietHours: flag(record["quietHours"], fallback.quietHours),
    quietFrom: clock(record["quietFrom"], fallback.quietFrom),
    quietTo: clock(record["quietTo"], fallback.quietTo),
    sendKey: pick(record["sendKey"], SEND_KEYS, fallback.sendKey),
    expandThinking: flag(record["expandThinking"], fallback.expandThinking),
    expandToolCalls: flag(record["expandToolCalls"], fallback.expandToolCalls),
    interfaceScale: pick(record["interfaceScale"], INTERFACE_SCALES, fallback.interfaceScale),
    fetchMinutes: pick(record["fetchMinutes"], FETCH_INTERVALS, fallback.fetchMinutes),
    threadRows: pick(record["threadRows"], THREAD_ROWS, fallback.threadRows),
    diffLayout: pick(record["diffLayout"], DIFF_LAYOUTS, fallback.diffLayout),
    ignoreWhitespace: flag(record["ignoreWhitespace"], fallback.ignoreWhitespace),
    dictationLanguages: texts(record["dictationLanguages"], fallback.dictationLanguages),
    microphone:
      typeof record["microphone"] === "string" ? record["microphone"] : fallback.microphone,
    voiceModel:
      typeof record["voiceModel"] === "string" && record["voiceModel"] !== ""
        ? record["voiceModel"]
        : fallback.voiceModel,
  }
}

const listeners = new Set<() => void>()
let cachedRaw: string | null | undefined
let cached: UiPreferences = DEFAULT_UI_PREFERENCES
let memoryRaw: string | null = null

const readRaw = (): string | null => readStored(STORAGE_KEY) ?? memoryRaw

export const uiPreferences = (): UiPreferences => {
  const raw = readRaw()
  if (raw !== cachedRaw) {
    cachedRaw = raw
    cached = parseUiPreferences(raw)
  }
  return cached
}

export const applyInterfaceScale = (): void => {
  const scale = uiPreferences().interfaceScale
  document.documentElement.style.fontSize = scale === 100 ? "" : `${scale}%`
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      applyInterfaceScale()
      listener()
    }
  }
  window.addEventListener("storage", onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", onStorage)
  }
}

export const setUiPreferences = (patch: Partial<UiPreferences>): void => {
  const next = { ...uiPreferences(), ...patch }
  memoryRaw = JSON.stringify(next)
  writeStored(STORAGE_KEY, memoryRaw)
  applyInterfaceScale()
  listeners.forEach((listener) => listener())
}

export const useUiPreferences = (): readonly [
  UiPreferences,
  (patch: Partial<UiPreferences>) => void,
] => {
  const preferences = useSyncExternalStore(subscribe, uiPreferences)
  const change = useCallback((patch: Partial<UiPreferences>) => setUiPreferences(patch), [])
  return [preferences, change]
}
