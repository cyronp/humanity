import captureUrl from "./capture.worklet.ts?worker&url"

export interface Microphone {
  readonly analyser: AnalyserNode
  readonly close: () => void
}

export interface MicrophoneChoice {
  readonly id: string
  readonly name: string
}

const NOT_REAL_DEVICES: ReadonlyArray<string> = ["", "default", "communications"]

const PROBLEMS: Readonly<Record<string, string>> = {
  NotAllowedError: "Humanity may not use it. Allow it in the system or browser settings.",
  NotFoundError: "None was found.",
  NotReadableError: "Another app may be using it.",
}

export const microphoneProblem = (error: unknown): string =>
  (error instanceof Error ? PROBLEMS[error.name] : undefined) ?? "It could not be started."

export const microphonesOf = (
  devices: ReadonlyArray<Pick<MediaDeviceInfo, "kind" | "deviceId" | "label">>,
): ReadonlyArray<MicrophoneChoice> =>
  devices
    .filter(
      ({ kind, deviceId, label }) =>
        kind === "audioinput" && label !== "" && !NOT_REAL_DEVICES.includes(deviceId),
    )
    .map(({ deviceId, label }) => ({
      id: deviceId,
      name: label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, ""),
    }))

const devices = (): MediaDevices | undefined =>
  (navigator as { readonly mediaDevices?: MediaDevices }).mediaDevices

export const listMicrophones = async (): Promise<ReadonlyArray<MicrophoneChoice>> => {
  try {
    return microphonesOf((await devices()?.enumerateDevices()) ?? [])
  } catch {
    return []
  }
}

export const openMicrophone = async (
  id: string,
  on: { readonly audio: (samples: Float32Array) => void; readonly unplugged: () => void },
): Promise<Microphone> => {
  const media = devices()
  if (media === undefined) throw new DOMException("", "NotAllowedError")
  const stream = await media.getUserMedia({
    audio: {
      ...(id === "" ? {} : { deviceId: { ideal: id } }),
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: true,
    },
  })
  const context = new AudioContext()
  const close = () => {
    for (const track of stream.getTracks()) track.stop()
    void context.close().catch(() => undefined)
  }
  try {
    await context.audioWorklet.addModule(captureUrl)
    const source = context.createMediaStreamSource(stream)
    const capture = new AudioWorkletNode(context, "speech-capture", { numberOfOutputs: 0 })
    capture.port.onmessage = ({ data }: MessageEvent<Float32Array>) => on.audio(data)
    const analyser = new AnalyserNode(context, {
      fftSize: 2048,
      smoothingTimeConstant: 0.75,
      minDecibels: -80,
      maxDecibels: -25,
    })
    source.connect(capture)
    source.connect(analyser)
    if (context.state === "suspended") await context.resume()
    stream.getAudioTracks()[0]?.addEventListener("ended", on.unplugged)
    return { analyser, close }
  } catch (error) {
    close()
    throw error
  }
}
