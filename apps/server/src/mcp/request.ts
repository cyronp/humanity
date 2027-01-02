const MAX_REPLY = 4_000_000

/** A request with keys in it never follows a server to another address. */
export const requestSameOrigin = async (url: string, init: RequestInit): Promise<Response> => {
  const response = await fetch(url, { ...init, redirect: "manual" })
  const location = response.headers.get("location")
  if (response.status < 300 || response.status > 399 || location === null) return response
  const next = new URL(location, url)
  if (next.origin !== new URL(url).origin) return response
  await response.body?.cancel()
  return fetch(next, { ...init, redirect: "manual" })
}

export const readText = async (
  response: Response,
  enough: (text: string) => boolean = () => false,
): Promise<string> => {
  const reader = response.body?.getReader()
  if (reader === undefined) return ""
  const decoder = new TextDecoder()
  let text = ""
  while (text.length < MAX_REPLY) {
    const { done, value } = await reader.read()
    if (done) break
    text += decoder.decode(value, { stream: true })
    if (enough(text)) break
  }
  // The stream of a server that has more to say would never end.
  await reader.cancel().catch(() => undefined)
  return text
}

export const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
