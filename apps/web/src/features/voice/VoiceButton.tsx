import { cn } from "cn"
import { Mic } from "lucide-react"
import { type PointerEvent, useRef, useState } from "react"
import { InputGroupButton } from "@/components/ui/input-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { shortcutLabel } from "@/lib/shortcuts"
import { useShortcut } from "@/lib/useShortcut"
import type { Voice } from "./useDictation.ts"
import { VoiceMenu } from "./VoiceMenu.tsx"

const HOLD_MS = 350

export function VoiceButton({
  voice,
  onTalk,
  onFocusBox,
  disabled = false,
}: {
  readonly voice: Voice
  readonly onTalk: () => void
  readonly onFocusBox: () => void
  readonly disabled?: boolean
}) {
  const pressedAt = useRef<number | undefined>(undefined)
  const [configuring, setConfiguring] = useState(false)
  const { listening, active } = voice

  const label = active ? "Stop voice input" : "Start voice input"
  const unavailable = disabled || !voice.ready

  useShortcut(
    "composer.voice",
    unavailable
      ? undefined
      : () => {
          if (active) voice.stop()
          else onTalk()
          onFocusBox()
        },
  )

  const press = () => {
    if (active) {
      pressedAt.current = undefined
      voice.stop()
      return
    }
    pressedAt.current = performance.now()
    onTalk()
  }
  const release = () => {
    const since = pressedAt.current
    pressedAt.current = undefined
    if (since !== undefined && performance.now() - since > HOLD_MS) voice.stop()
  }

  return (
    <span className="relative flex shrink-0">
      <span role="status" className="sr-only">
        {listening ? `Listening in ${voice.language.name}` : ""}
      </span>
      {configuring && (
        <VoiceMenu voice={voice} onClose={() => setConfiguring(false)} onClosed={onFocusBox} />
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <InputGroupButton
            variant="muted"
            size="icon-sm"
            disabled={unavailable}
            aria-pressed={active}
            aria-haspopup="menu"
            aria-label={label}
            className={cn(
              "touch-none",
              active && "bg-destructive/15 text-destructive hover:text-destructive",
            )}
            onContextMenu={(event) => {
              event.preventDefault()
              if (pressedAt.current === undefined) setConfiguring(true)
            }}
            onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
              if (event.button !== 0 || event.ctrlKey) return
              event.currentTarget.setPointerCapture(event.pointerId)
              press()
            }}
            onPointerUp={release}
            onPointerCancel={release}
            onKeyDown={(event) => {
              if (event.key === "Escape" && active) {
                event.preventDefault()
                event.stopPropagation()
                voice.cancel()
                return
              }
              if (event.key !== " " && event.key !== "Enter") return
              event.preventDefault()
              if (!event.repeat) press()
            }}
            onKeyUp={(event) => {
              if (event.key === " " || event.key === "Enter") release()
            }}
          >
            <Mic />
          </InputGroupButton>
        </TooltipTrigger>
        <TooltipContent>{`${label} (${shortcutLabel("composer.voice")})`}</TooltipContent>
      </Tooltip>
    </span>
  )
}
