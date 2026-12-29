import type { LocalServer } from "@humanity/contracts"

/** The server started in each run's own terminals, by run. */
export const runServers = (
  servers: ReadonlyArray<Pick<LocalServer, "terminalId" | "url">>,
  terminals: Readonly<Record<string, ReadonlyArray<string>>>,
): Readonly<Record<string, string | undefined>> =>
  Object.fromEntries(
    Object.entries(terminals).map(([run, owned]) => [
      run,
      servers.find(({ terminalId }) => terminalId !== null && owned.includes(terminalId))?.url,
    ]),
  )

/** Whether two of the addresses are one server. */
export const sameServer = (urls: ReadonlyArray<string | undefined>): boolean => {
  const origins = urls.flatMap((url) => {
    if (url === undefined) return []
    try {
      const { protocol, host } = new URL(url)
      return [`${protocol}//${host.replace(/^(127\.0\.0\.1|\[::1\])/, "localhost")}`]
    } catch {
      return [url]
    }
  })
  return new Set(origins).size < origins.length
}
