import { useAtomSet, useAtomValue } from "@effect/atom-react"
import type {
  BuiltInProvider,
  ProviderAccount,
  ShellInfo,
  TerminalId,
  TerminalInfo,
} from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  closeTerminalAtom,
  openTerminalAtom,
  shellsAtom,
  terminalsAtom,
  writeTerminalAtom,
} from "@/features/terminal/atoms"
import { describeCause } from "@/lib/errors"
import { signInCommand, signInUsesPowerShell } from "./summary.ts"

const HOME = JSON.stringify({ _tag: "Home" })

export const signInShell = (
  shells: ReadonlyArray<ShellInfo>,
  powerShell: boolean,
): string | null =>
  powerShell
    ? (shells.find(({ id, name }) => /pwsh|powershell/i.test(`${id} ${name}`))?.id ?? null)
    : null

export const signInStopped = (
  terminal: Pick<TerminalInfo, "state" | "busy" | "lastExitCode"> | undefined,
): boolean =>
  terminal !== undefined &&
  (terminal.state === "exited" ||
    (terminal.busy === false && terminal.lastExitCode !== null && terminal.lastExitCode !== 0))

/** Runs the provider's own sign-in in a terminal of its own, which closes once it is no longer needed. */
export function useSignIn(provider: BuiltInProvider, account: ProviderAccount) {
  const shells = useAtomValue(shellsAtom)
  const terminals = useAtomValue(terminalsAtom(HOME))
  const open = useAtomSet(openTerminalAtom, { mode: "promiseExit" })
  const write = useAtomSet(writeTerminalAtom, { mode: "promiseExit" })
  const close = useAtomSet(closeTerminalAtom, { mode: "promiseExit" })
  const [opened, setOpened] = useState<TerminalInfo>()
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string>()
  const current = useRef<TerminalId>(undefined)
  const attempt = useRef(0)
  const connected = account.status.connection._tag === "Connected"

  const stop = useCallback(() => {
    attempt.current += 1
    const terminalId = current.current
    current.current = undefined
    if (terminalId !== undefined) void close({ payload: { terminalId } })
  }, [close])

  useEffect(() => stop, [stop])
  useEffect(() => {
    if (connected) stop()
  }, [connected, stop])

  const start = async () => {
    stop()
    const mine = attempt.current
    setStarting(true)
    setError(undefined)
    setOpened(undefined)
    const { status } = account
    const target = {
      home: account.isDefault ? null : status.home,
      executable: status.executable,
    }
    const shell = signInShell(
      AsyncResult.isSuccess(shells) ? shells.value : [],
      signInUsesPowerShell(target),
    )
    const exit = await open({ payload: { owner: { _tag: "Home" }, shell } })
    if (Exit.isFailure(exit)) {
      if (mine === attempt.current) {
        setStarting(false)
        setError(describeCause(exit.cause))
      }
      return
    }
    const terminal = exit.value
    if (mine !== attempt.current) {
      void close({ payload: { terminalId: terminal.id } })
      return
    }
    current.current = terminal.id
    setOpened(terminal)
    setStarting(false)
    const written = await write({
      payload: { terminalId: terminal.id, data: `${signInCommand(provider, target)}\r` },
    })
    if (Exit.isFailure(written) && mine === attempt.current) {
      stop()
      setOpened(undefined)
      setError(describeCause(written.cause))
    }
  }

  const cancel = () => {
    stop()
    setStarting(false)
    setOpened(undefined)
  }

  const live =
    opened !== undefined && AsyncResult.isSuccess(terminals)
      ? terminals.value.find(({ id }) => id === opened.id)
      : undefined

  return {
    start,
    cancel,
    error: connected ? undefined : error,
    waiting: !connected && (starting || opened !== undefined),
    stopped: signInStopped(live),
    terminal: connected ? undefined : (live ?? opened),
  }
}
