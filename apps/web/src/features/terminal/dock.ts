import { useCallback, useState } from "react"
import { readStored, writeStored } from "@/lib/storage"
import { threadMemory } from "@/lib/threadMemory"

export const parseFlag = (raw: string | null, fallback: boolean): boolean =>
  raw === "1" ? true : raw === "0" ? false : fallback

export const useStoredFlag = (key: string, fallback: boolean) => {
  const [value, setValue] = useState(() => parseFlag(readStored(key), fallback))
  const set = useCallback(
    (next: boolean) => {
      setValue(next)
      writeStored(key, next ? "1" : "0")
    },
    [key],
  )
  return [value, set] as const
}

export const openDocks = threadMemory(
  "humanity.terminals-open",
  (value) => value === true,
  (open) => open,
)

export const DOCK_HEIGHT_KEY = "humanity.terminalHeight"
export const TERMINAL_PLACE_KEY = "humanity.terminalPlace"
export const RAIL_SHOWN_KEY = "humanity.rail"

export const DOCK_MIN_HEIGHT = 120
export const DOCK_DEFAULT_HEIGHT = 260
/** What a terminal leaves to the chat, or to the tools, above it. */
export const ABOVE_MIN_HEIGHT = 200

export type TerminalPlace = "right" | "bottom"

export const parseTerminalPlace = (raw: string | null): TerminalPlace =>
  raw === "bottom" ? "bottom" : "right"

export const useTerminalPlace = () => {
  const [place, setPlace] = useState(() => parseTerminalPlace(readStored(TERMINAL_PLACE_KEY)))
  const set = useCallback((next: TerminalPlace) => {
    setPlace(next)
    writeStored(TERMINAL_PLACE_KEY, next)
  }, [])
  return [place, set] as const
}

const activeTerminals = new Map<string, string>()

export const lastActiveTerminal = (ownerKey: string) => activeTerminals.get(ownerKey)
export const rememberActiveTerminal = (ownerKey: string, terminalId: string) =>
  void activeTerminals.set(ownerKey, terminalId)

export const pickActive = (
  terminals: ReadonlyArray<{ readonly id: string }>,
  wanted: string | undefined,
): string | undefined =>
  terminals.find((terminal) => terminal.id === wanted)?.id ?? terminals.at(-1)?.id

export const cycleTerminal = (
  terminals: ReadonlyArray<{ readonly id: string }>,
  current: string | undefined,
  step: 1 | -1,
): string | undefined => {
  if (terminals.length === 0) return undefined
  const index = terminals.findIndex((terminal) => terminal.id === current)
  const next = (Math.max(index, 0) + step + terminals.length) % terminals.length
  return terminals[next]?.id
}
