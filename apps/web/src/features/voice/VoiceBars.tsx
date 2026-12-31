import { X } from "lucide-react"
import { useEffect, useRef } from "react"
import { Hint } from "@/components/Hint"
import { InputGroupButton } from "@/components/ui/input-group"
import { prefersReducedMotion } from "@/lib/motion"
import { barLevels } from "./levels.ts"
import type { Voice } from "./useDictation.ts"

const BAR = 3
const GAP = 3
const HEIGHT = 28
const CALM_FRAME_MS = 200

const paint = (canvas: HTMLCanvasElement, analyser: AnalyserNode | undefined) => {
  const context = canvas.getContext("2d")
  if (context === null) return
  const scale = window.devicePixelRatio
  const width = canvas.clientWidth
  if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale)
  if (canvas.height !== Math.round(HEIGHT * scale)) canvas.height = Math.round(HEIGHT * scale)
  const bars = Math.max(1, Math.floor((width + GAP) / (BAR + GAP)))
  const spectrum = new Uint8Array(analyser?.frequencyBinCount ?? 0)
  analyser?.getByteFrequencyData(spectrum)
  const hzPerBin = analyser === undefined ? 1 : analyser.context.sampleRate / analyser.fftSize
  const left = (width - (bars * (BAR + GAP) - GAP)) / 2
  context.setTransform(scale, 0, 0, scale, 0, 0)
  context.clearRect(0, 0, width, HEIGHT)
  context.fillStyle = getComputedStyle(canvas).color
  barLevels(spectrum, hzPerBin, bars).forEach((level, index) => {
    const height = Math.max(BAR, level * HEIGHT)
    context.globalAlpha = level === 0 ? 0.3 : 0.55 + level * 0.45
    context.beginPath()
    context.roundRect(left + index * (BAR + GAP), (HEIGHT - height) / 2, BAR, height, BAR / 2)
    context.fill()
  })
}

export function VoiceBars({ voice }: { readonly voice: Voice }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { analyser } = voice

  useEffect(() => {
    const calm = prefersReducedMotion()
    let frame = 0
    let painted = -Infinity
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw)
      if (calm && now - painted < CALM_FRAME_MS) return
      painted = now
      if (canvas.current !== null) paint(canvas.current, analyser)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [analyser])

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 pr-1 duration-150 animate-in fade-in-0 motion-reduce:animate-none">
      <Hint label="Cancel voice input">
        <InputGroupButton
          variant="muted"
          size="icon-sm"
          aria-label="Cancel voice input"
          onClick={voice.cancel}
        >
          <X />
        </InputGroupButton>
      </Hint>
      <canvas
        ref={canvas}
        aria-hidden="true"
        className="h-7 min-w-0 flex-1 text-foreground"
        data-voice-bars
      />
    </div>
  )
}
