import { maskCommandSecrets } from "./Secrets.ts"

const HIDDEN = "[hidden]"

const SENSITIVE_PARAM =
  /(?:^|[-_.])(?:access|api|auth|bearer|code|credentials?|email|jwt|key|nonce|otp|pass|passwd|password|pwd|secret|session|sid|sig|signature|state|ticket|token)(?:$|[-_.])|token|secret|passw|apikey|signature|sessionid/i

const looksGenerated = (value: string): boolean =>
  value.length >= 20 && /\d/.test(value) && /[a-z]/i.test(value) && !/[\s/]/.test(value)

const maskParams = (params: string): string =>
  params
    .split("&")
    .map((pair) => {
      const at = pair.indexOf("=")
      if (at === -1) return looksGenerated(pair) ? HIDDEN : pair
      const name = pair.slice(0, at)
      const value = pair.slice(at + 1)
      return value !== "" && (SENSITIVE_PARAM.test(name) || looksGenerated(value))
        ? `${name}=${HIDDEN}`
        : pair
    })
    .join("&")

/** An address without its password and without the values of its sensitive parameters. */
export const maskUrl = (url: string): string => {
  const hashAt = url.indexOf("#")
  const beforeHash = hashAt === -1 ? url : url.slice(0, hashAt)
  const hash = hashAt === -1 ? "" : url.slice(hashAt + 1)
  const queryAt = beforeHash.indexOf("?")
  const base = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt)
  const query = queryAt === -1 ? "" : beforeHash.slice(queryAt + 1)
  const plain = base
    .replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@\s]*@/i, `$1${HIDDEN}@`)
    .split("/")
    .map((part, index) => (index > 2 && part.length >= 32 && looksGenerated(part) ? HIDDEN : part))
    .join("/")
  return [
    plain,
    queryAt === -1 ? "" : `?${maskParams(query)}`,
    hashAt === -1 ? "" : `#${hash.includes("=") ? maskParams(hash) : hash}`,
  ].join("")
}

const URLS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>`)\]}]+/gi
const HEADERS =
  /\b(proxy-authorization|authorization|set-cookie|cookie|x-api-key|x-auth-token|x-csrf-token)(["']?\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\n]+)/gi
const FIELDS =
  /(["']?[\w-]*(?:api[-_]?key|secret|token|passw(?:or)?d|credential)[\w-]*["']?\s*[:=]\s*)("[^"\n]+"|'[^'\n]+'|[^\s,;}\]]+)/gi
const JSON_WEB_TOKEN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g
const BEARER = /\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi

/** Text for a report: no headers that sign a request, no tokens, no sensitive address values. */
export const redactText = (text: string): string =>
  text
    .split("\n")
    .map((line) =>
      maskCommandSecrets(
        line
          .replace(HEADERS, (_, name: string, sep: string) => `${name}${sep}${HIDDEN}`)
          .replace(URLS, maskUrl)
          .replace(JSON_WEB_TOKEN, HIDDEN)
          .replace(BEARER, (_, scheme: string) => `${scheme} ${HIDDEN}`)
          .replace(FIELDS, (found: string, name: string, value: string) =>
            value.includes(HIDDEN) ? found : `${name}${HIDDEN}`,
          ),
      ),
    )
    .join("\n")
