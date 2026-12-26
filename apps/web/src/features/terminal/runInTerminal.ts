import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { hiddenCharacterIn, type Session, type TerminalInfo } from "@humanity/contracts"
import { Exit } from "effect"
import { useCallback, useMemo } from "react"
import { AsyncResult } from "effect/reactivity"
import { describeCause } from "@/lib/errors"
import { openTerminalAtom, terminalsAtom, writeTerminalAtom } from "./atoms.ts"
import { lastActiveTerminal } from "./dock.ts"
import { openTerminalDock, showTerminal } from "./showTerminal.ts"

export const SHELL_LANGUAGES = new Set([
  "sh",
  "bash",
  "zsh",
  "fish",
  "shell",
  "shellscript",
  "console",
  "pwsh",
  "powershell",
  "ps1",
  "cmd",
  "bat",
])

export const runnableCommand = (code: string): string =>
  code
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/^\s*(?:\$|PS [^>]*>|>)\s+/, ""))
    .join("\n")
    .trim()

export const pickRunTarget = (
  terminals: ReadonlyArray<TerminalInfo>,
  preferred: string | undefined,
): TerminalInfo | undefined => {
  const idle = terminals.filter((terminal) => terminal.busy !== true)
  return idle.find((terminal) => terminal.id === preferred) ?? idle[0]
}

export const useRunInTerminal = (session: Session) => {
  const ownerJson = JSON.stringify({ _tag: "Session", sessionId: session.id })
  const listed = useAtomValue(terminalsAtom(ownerJson))
  const open = useAtomSet(openTerminalAtom, { mode: "promiseExit" })
  const write = useAtomSet(writeTerminalAtom, { mode: "promiseExit" })
  const terminals = useMemo(() => (AsyncResult.isSuccess(listed) ? listed.value : []), [listed])

  return useCallback(
    async (code: string): Promise<string | undefined> => {
      const command = runnableCommand(code)
      if (command === "") return "There is no command to run."
      const hidden = hiddenCharacterIn(command)
      if (hidden !== undefined) {
        return `The command has a control or invisible character (${hidden}); copy it and check it instead.`
      }
      openTerminalDock(session.id)
      let target = pickRunTarget(terminals, lastActiveTerminal(session.id))?.id
      if (target === undefined) {
        const opened = await open({
          payload: { owner: { _tag: "Session", sessionId: session.id }, shell: null },
        })
        if (Exit.isFailure(opened)) return describeCause(opened.cause)
        target = opened.value.id
      }
      showTerminal(session.id, target)
      const written = await write({
        payload: { terminalId: target, data: `${command.replaceAll("\n", "\r")}\r` },
      })
      return Exit.isFailure(written) ? describeCause(written.cause) : undefined
    },
    [open, write, terminals, session.id],
  )
}
