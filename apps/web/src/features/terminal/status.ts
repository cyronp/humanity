import type { TerminalInfo } from "@humanity/contracts"

const STOPPED_BY_PERSON = 130

/** The last command ended badly, and not because someone stopped it with Ctrl+C. */
export const hasFailed = (
  terminal: Pick<TerminalInfo, "state" | "busy" | "exitCode" | "lastExitCode">,
): boolean => {
  if (terminal.busy === true) return false
  const code = terminal.state === "exited" ? terminal.exitCode : terminal.lastExitCode
  return code !== null && code !== 0 && code !== STOPPED_BY_PERSON
}

/** The page the running command serves: the last address it printed since it started. */
export const pageOf = (
  terminal: Pick<TerminalInfo, "busy" | "busySince" | "urls">,
): string | undefined => {
  const { busy, busySince, urls } = terminal
  if (busy !== true || busySince === null) return undefined
  return urls.findLast((offer) => Date.parse(offer.seenAt) >= Date.parse(busySince))?.url
}
