import { useAtomSet, useAtomValue } from "@effect/atom-react"
import type { AddedAgent, TerminalId } from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useEffect, useRef, useState } from "react"
import { closeTerminalAtom, terminalsAtom } from "@/features/terminal/atoms"
import { failureMessage } from "@/lib/errors"
import { HumanityClient, keys } from "@/lib/rpc"

const reactivityKeys = [keys.provider("acp")]
const signInAtom = HumanityClient.mutation("AddedAgents.signIn")
const stopSignInAtom = HumanityClient.mutation("AddedAgents.stopSignIn")

const HOME = JSON.stringify({ _tag: "Home" })

/** Signs in to an added agent the way it offers: it opens the browser, or asks in a terminal. */
export function useAgentSignIn(agent: AddedAgent, check: () => Promise<void>) {
  const signIn = useAtomSet(signInAtom, { mode: "promiseExit" })
  const stop = useAtomSet(stopSignInAtom, { mode: "promiseExit" })
  const close = useAtomSet(closeTerminalAtom, { mode: "promiseExit" })
  const terminals = useAtomValue(terminalsAtom(HOME))
  const [waiting, setWaiting] = useState(false)
  const [terminalId, setTerminalId] = useState<TerminalId>()
  const [error, setError] = useState<string>()
  const attempt = useRef(0)

  const terminal =
    terminalId !== undefined && AsyncResult.isSuccess(terminals)
      ? terminals.value.find(({ id }) => id === terminalId)
      : undefined
  const ended =
    terminal !== undefined &&
    (terminal.state === "exited" || (terminal.busy === false && terminal.lastExitCode !== null))

  const closeTerminal = () => {
    setTerminalId(undefined)
    if (terminalId !== undefined) void close({ payload: { terminalId } })
  }

  const start = async (signInId: string) => {
    closeTerminal()
    attempt.current += 1
    const mine = attempt.current
    setError(undefined)
    setWaiting(true)
    const exit = await signIn({ payload: { id: agent.id, signInId }, reactivityKeys })
    if (mine !== attempt.current) return
    setWaiting(false)
    if (Exit.isFailure(exit)) setError(failureMessage(exit))
    else if (exit.value._tag === "InTerminal") setTerminalId(exit.value.terminal.id)
  }

  const cancel = () => {
    attempt.current += 1
    setWaiting(false)
    void stop({ payload: { id: agent.id } })
  }

  const finish = async () => {
    await check()
    closeTerminal()
  }

  // The agent's own command ended, so what it says about being signed in may have changed.
  const latest = useRef(check)
  useEffect(() => {
    latest.current = check
  }, [check])
  useEffect(() => {
    if (ended) void latest.current()
  }, [ended])

  const connected = agent.connection._tag === "Connected"
  useEffect(() => {
    if (!connected || terminalId === undefined) return
    void close({ payload: { terminalId } })
  }, [connected, terminalId, close])

  return {
    start,
    cancel,
    finish,
    waiting,
    terminal: connected ? undefined : terminal,
    error: connected ? undefined : error,
  }
}
