import {
  DEFAULT_DAEMON_PORT,
  DEFAULT_DESKTOP_PORT,
  isIsolatedPartition,
  isLoopbackHost,
  PREVIEW_PARTITION,
} from "@humanity/contracts"
import { isAbsolute, join, relative, resolve } from "node:path"

/** The page state a webview gets. Whatever else it asks for, it gets the Browser's own. */
export const previewPartitionOf = (asked: unknown): string =>
  isIsolatedPartition(asked) ? asked : PREVIEW_PARTITION

export type GuestDestination = "page" | "own" | "external" | "blocked"

export const guestDestinationOf = (url: string, appOrigin: string): GuestDestination => {
  if (url === "" || url === "about:blank") return "page"
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return "blocked"
  }
  if (parsed.protocol === "mailto:") return "external"
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "blocked"
  if (parsed.origin === appOrigin) return "own"
  if (isLoopbackHost(parsed.hostname)) {
    const port = Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80))
    const app = new URL(appOrigin)
    const own = new Set([DEFAULT_DAEMON_PORT, DEFAULT_DESKTOP_PORT, Number(app.port || 80)])
    if (own.has(port)) return "own"
  }
  return "page"
}

export interface GuestKey {
  readonly type: string
  readonly key: string
  readonly code: string
  readonly control: boolean
  readonly shift: boolean
  readonly alt: boolean
  readonly meta: boolean
}

export const isAppShortcut = (key: GuestKey, mac: boolean): boolean => {
  if (key.type !== "keyDown") return false
  if (key.code === "Backquote") return key.control && !key.alt && !key.meta
  if (key.key.toLowerCase() !== "f" || key.shift || key.alt) return false
  return mac ? key.meta && !key.control : key.control && !key.meta
}

const MAX_RECORDING_BYTES = 50 * 1024 * 1024

export const recordingPath = (
  home: string,
  threadId: string,
  size: number,
  now: Date,
): { readonly path: string } | { readonly refused: string } => {
  if (!/^[\w-]{1,128}$/.test(threadId)) return { refused: "That is not a thread." }
  if (size <= 0) return { refused: "The recording is empty." }
  if (size > MAX_RECORDING_BYTES) return { refused: "The recording is larger than 50 MB." }
  const stamp = now.toISOString().replace(/[:.]/g, "-")
  return { path: join(home, "recordings", threadId, `${stamp}.webm`) }
}

export const isRecording = (home: string, path: string): boolean => {
  const inside = relative(join(home, "recordings"), resolve(path))
  return inside !== "" && !inside.startsWith("..") && !isAbsolute(inside)
}

export interface NetworkFailure {
  readonly method: string
  readonly url: string
  readonly status: number | null
  readonly errorText: string
  readonly durationMs: number | null
}

interface PendingRequest {
  readonly method: string
  readonly url: string
  readonly startedAt: number
}

const MAX_TRACKED_REQUESTS = 500

const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}

const textOf = (value: unknown): string => (typeof value === "string" ? value : "")

const numberOf = (value: unknown): number | null => (typeof value === "number" ? value : null)

export const makeNetworkTracker = () => {
  const pending = new Map<string, PendingRequest>()
  const forget = (id: string) => pending.delete(id)
  const durationOf = (request: PendingRequest | undefined, timestamp: number | null) =>
    request === undefined || timestamp === null
      ? null
      : Math.max(0, (timestamp - request.startedAt) * 1000)

  return (method: string, params: unknown): NetworkFailure | undefined => {
    const fields = recordOf(params)
    const id = textOf(fields["requestId"])
    if (method === "Network.requestWillBeSent") {
      const request = recordOf(fields["request"])
      if (pending.size >= MAX_TRACKED_REQUESTS) {
        const oldest = pending.keys().next().value
        if (oldest !== undefined) pending.delete(oldest)
      }
      pending.set(id, {
        method: textOf(request["method"]) || "GET",
        url: textOf(request["url"]),
        startedAt: numberOf(fields["timestamp"]) ?? 0,
      })
      return undefined
    }
    if (method === "Network.responseReceived") {
      const response = recordOf(fields["response"])
      const status = numberOf(response["status"])
      const request = pending.get(id)
      if (status === null || status < 400) return undefined
      forget(id)
      return {
        method: request?.method ?? "GET",
        url: textOf(response["url"]) || request?.url || "",
        status,
        errorText: textOf(response["statusText"]),
        durationMs: durationOf(request, numberOf(fields["timestamp"])),
      }
    }
    if (method === "Network.loadingFinished") {
      forget(id)
      return undefined
    }
    if (method === "Network.loadingFailed") {
      const request = pending.get(id)
      forget(id)
      if (fields["canceled"] === true || request === undefined) return undefined
      return {
        method: request.method,
        url: request.url,
        status: null,
        errorText: textOf(fields["errorText"]),
        durationMs: durationOf(request, numberOf(fields["timestamp"])),
      }
    }
    return undefined
  }
}

export const fullPageClip = (
  size: { readonly width: number; readonly height: number },
  maxHeight: number,
) => ({
  x: 0,
  y: 0,
  width: Math.max(1, Math.ceil(size.width)),
  height: Math.max(1, Math.min(Math.ceil(size.height), maxHeight)),
  scale: 1,
})
