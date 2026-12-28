import { threadSignal } from "@/lib/threadSignal"
import { openDocks } from "./dock.ts"

export interface ShowTerminalRequest {
  readonly terminal: string
  readonly nonce: number
}

const docks = threadSignal()
const terminals = threadSignal<ShowTerminalRequest>()

export const openTerminalDock = (owner: string) => {
  openDocks.write(owner, true)
  docks.send(owner)
}

export const onOpenTerminalDock = docks.listen

let nonce = 0

export const showTerminal = (owner: string, terminal: string) =>
  void terminals.send(owner, { terminal, nonce: ++nonce })

export const onShowTerminal = terminals.listen

export const findTerminal = <T extends { readonly id: string; readonly ordinal: number }>(
  terminals: ReadonlyArray<T>,
  reference: string,
): T | undefined => {
  const trimmed = reference.trim().replace(/^#/, "")
  return /^\d+$/.test(trimmed)
    ? terminals.find((terminal) => terminal.ordinal === Number(trimmed))
    : terminals.find((terminal) => terminal.id === trimmed)
}
