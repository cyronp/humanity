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
