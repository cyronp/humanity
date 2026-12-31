import type { DesktopPreviewBridge } from "@humanity/contracts"
import { useEffect, useRef, useState } from "react"

const MAX_BYTES = 50 * 1024 * 1024
const MAX_MS = 10 * 60 * 1000
const FRAME_RATE = 30

export const pageStream = async (
  bridge: DesktopPreviewBridge,
  guest: number,
): Promise<MediaStream> => {
  await bridge.prepareCapture(guest)
  return navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: FRAME_RATE },
    audio: false,
  })
}

const FRAMES_PER_SECOND = 8
const LOST_FRAMES = 10
export const MAX_AGENT_MS = 2 * 60 * 1000

export const framesStream = async (
  bridge: Pick<DesktopPreviewBridge, "capture">,
  guest: number,
  onLost: () => void,
): Promise<MediaStream> => {
  const canvas = document.createElement("canvas")
  const context = canvas.getContext("2d")
  if (context === null) throw new Error("The page could not be recorded.")
  const draw = async () => {
    const png = await bridge.capture(guest)
    const image = await createImageBitmap(new Blob([png.slice()], { type: "image/png" }))
    if (canvas.dataset["sized"] === undefined) {
      canvas.width = image.width
      canvas.height = image.height
      canvas.dataset["sized"] = ""
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    image.close()
  }
  await draw()
  const stream = canvas.captureStream(FRAMES_PER_SECOND)
  const live = () => stream.getVideoTracks().some((track) => track.readyState === "live")
  const follow = async () => {
    let lost = 0
    while (live()) {
      const began = Date.now()
      await draw().then(
        () => void (lost = 0),
        () => void lost++,
      )
      if (lost >= LOST_FRAMES) return onLost()
      const left = 1000 / FRAMES_PER_SECOND - (Date.now() - began)
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, left)))
    }
  }
  void follow()
  return stream
}

const stopStream = (stream: MediaStream | undefined) => {
  for (const track of stream?.getTracks() ?? []) track.stop()
}

export const formatElapsed = (ms: number): string => {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
}

export type RecorderState =
  | { readonly _tag: "Idle" }
  | { readonly _tag: "Recording"; readonly since: number; readonly tabId: string }
  | { readonly _tag: "Saving" }
  | { readonly _tag: "Saved"; readonly path: string }
  | { readonly _tag: "Failed"; readonly reason: string }

const describe = (cause: unknown) =>
  cause instanceof Error ? cause.message : "The page could not be recorded."

export const usePageRecorder = (bridge: DesktopPreviewBridge | undefined, threadId: string) => {
  const [state, setState] = useState<RecorderState>({ _tag: "Idle" })
  const [now, setNow] = useState(() => Date.now())
  const session = useRef<{
    recorder: MediaRecorder
    stream: MediaStream
    timer: ReturnType<typeof setTimeout>
    done: Promise<RecorderState>
  } | null>(null)
  const lastByAgent = useRef<Promise<RecorderState> | undefined>(undefined)

  useEffect(() => {
    if (state._tag !== "Recording") return
    const tick = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(tick)
  }, [state._tag])

  useEffect(
    () => () => {
      const current = session.current
      if (current === null) return
      clearTimeout(current.timer)
      if (current.recorder.state !== "inactive") current.recorder.stop()
    },
    [],
  )

  const stop = () => {
    const current = session.current
    if (current === null) return
    clearTimeout(current.timer)
    if (current.recorder.state !== "inactive") current.recorder.stop()
  }

  const start = async (
    guest: number,
    tabId: string,
    byAgent = false,
  ): Promise<string | undefined> => {
    if (bridge === undefined) return "Recording needs Humanity's desktop app."
    if (session.current !== null) return "The page is already being recorded."
    try {
      const stream = byAgent
        ? await framesStream(bridge, guest, stop)
        : await pageStream(bridge, guest)
      let settle: (outcome: RecorderState) => void = () => undefined
      const done = new Promise<RecorderState>((resolve) => {
        settle = resolve
      })
      const finish = (outcome: RecorderState) => {
        setState(outcome)
        settle(outcome)
      }
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm"
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 })
      const chunks: Array<Blob> = []
      let size = 0
      recorder.ondataavailable = (event) => {
        if (event.data.size === 0) return
        chunks.push(event.data)
        size += event.data.size
        if (size >= MAX_BYTES) stop()
      }
      recorder.onstop = () => {
        stopStream(stream)
        session.current = null
        setState({ _tag: "Saving" })
        void (async () => {
          try {
            const blob = new Blob(chunks, { type: "video/webm" })
            const bytes = new Uint8Array(await blob.arrayBuffer()).slice(0, MAX_BYTES)
            const path = await bridge.saveRecording(threadId, bytes)
            finish({ _tag: "Saved", path })
          } catch (cause) {
            finish({ _tag: "Failed", reason: describe(cause) })
          }
        })()
      }
      for (const track of stream.getVideoTracks()) track.addEventListener("ended", stop)
      const timer = setTimeout(stop, byAgent ? MAX_AGENT_MS : MAX_MS)
      session.current = { recorder, stream, timer, done }
      lastByAgent.current = byAgent ? done : undefined
      recorder.start(1000)
      const since = Date.now()
      setNow(since)
      setState({ _tag: "Recording", since, tabId })
      return undefined
    } catch (cause) {
      setState({ _tag: "Failed", reason: describe(cause) })
      return describe(cause)
    }
  }

  const finishForAgent = async (): Promise<RecorderState | undefined> => {
    const done = lastByAgent.current
    if (done === undefined) return undefined
    stop()
    lastByAgent.current = undefined
    return done
  }

  const dismiss = () => setState({ _tag: "Idle" })
  const elapsed = state._tag === "Recording" ? formatElapsed(now - state.since) : undefined

  return { state, elapsed, start, stop, finishForAgent, dismiss }
}
