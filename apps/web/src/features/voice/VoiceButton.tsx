import { cn } from "cn"
import { Mic, MicOff, X } from "lucide-react"
import { type PointerEvent, useEffect, useEffectEvent, useRef, useState } from "react"
import { InputGroupButton } from "@/components/ui/input-group"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import {
  type Dictation,
  recognitionClass,
  speechSupport,
  type SpeechSupport,
  startDictation,
} from "./speech.ts"

const HOLD_MS = 350

/** Dictation into the draft: hold to talk, or press once to start and again to stop. */
export function VoiceButton({
  onDictated,
  disabled = false,
}: {
  readonly onDictated: (text: string) => void
  readonly disabled?: boolean
}) {
  const [support, setSupport] = useState<SpeechSupport>("checking")
  const [heard, setHeard] = useState<string>()
  const [problem, setProblem] = useState<string>()
  const running = useRef<Dictation | undefined>(undefined)
  const pressedAt = useRef<number | undefined>(undefined)
  const listening = heard !== undefined
  const lang = navigator.language

  useEffect(() => {
    let current = true
    void speechSupport(recognitionClass(), lang).then((state) => {
      if (current) setSupport(state)
    })
    return () => {
      current = false
    }
  }, [lang])

  const cancel = useEffectEvent(() => {
    running.current?.cancel()
    running.current = undefined
  })
  // Another thread unmounts this. A closed or hidden window stops the microphone as well.
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") cancel()
    }
    window.addEventListener("pagehide", cancel)
    document.addEventListener("visibilitychange", hidden)
    return () => {
      window.removeEventListener("pagehide", cancel)
      document.removeEventListener("visibilitychange", hidden)
      cancel()
    }
  }, [])

  const start = () => {
    const api = recognitionClass()
    if (api === undefined || running.current !== undefined) return
    setProblem(undefined)
    setHeard("")
    running.current = startDictation(api, lang, {
      heard: setHeard,
      done: (text, failure) => {
        running.current = undefined
        setHeard(undefined)
        setProblem(failure)
        if (text !== undefined) onDictated(text)
      },
    })
  }

  const press = () => {
    if (listening) {
      pressedAt.current = undefined
      running.current?.stop()
      return
    }
    pressedAt.current = performance.now()
    start()
  }
  const release = () => {
    const since = pressedAt.current
    pressedAt.current = undefined
    if (since !== undefined && performance.now() - since > HOLD_MS) running.current?.stop()
  }

  const install = async () => {
    const api = recognitionClass()
    setSupport("installing")
    const installed = await api
      ?.install?.({ langs: [lang], processLocally: true })
      .catch(() => false)
    setSupport(installed === true ? "ready" : "unavailable")
  }

  if (support !== "ready") {
    return (
      <Popover>
        <PopoverTrigger asChild disabled={disabled || support === "checking"}>
          <InputGroupButton variant="muted" size="icon-sm" aria-label="Dictate a message">
            <MicOff />
          </InputGroupButton>
        </PopoverTrigger>
        <PopoverContent side="top" align="end" className="w-72 text-2sm">
          <p className="font-medium">
            {support === "installing" ? "Getting the speech model…" : "Dictation is not set up"}
          </p>
          <p className="text-muted-foreground">
            {support === "installable"
              ? `Your browser can recognize speech on this device, once it has downloaded the model for ${lang}.`
              : support === "installing"
                ? "You can go on typing. The microphone is off."
                : "Humanity only uses speech recognition that runs on this device, and this browser offers none for your language."}
          </p>
          {support === "installable" && (
            <Button size="sm" className="self-start" onClick={() => void install()}>
              Download the model
            </Button>
          )}
        </PopoverContent>
      </Popover>
    )
  }

  return (
    <>
      <span role="status" className="sr-only">
        {listening ? "Listening" : (problem ?? "")}
      </span>
      {listening && (
        <span className="flex min-w-0 items-center gap-1">
          <span className="max-w-48 truncate text-2sm text-muted-foreground" title={heard}>
            {heard === "" ? "Listening…" : heard}
          </span>
          <InputGroupButton
            variant="muted"
            size="icon-sm"
            aria-label="Cancel dictation"
            onClick={() => {
              pressedAt.current = undefined
              running.current?.cancel()
            }}
          >
            <X />
          </InputGroupButton>
        </span>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <InputGroupButton
            variant="muted"
            size="icon-sm"
            disabled={disabled}
            aria-pressed={listening}
            aria-label={listening ? "Stop dictating" : "Dictate a message"}
            className={cn(
              "touch-none",
              listening && "bg-destructive/15 text-destructive hover:text-destructive",
              problem !== undefined && "text-warning",
            )}
            onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
              if (event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              press()
            }}
            onPointerUp={release}
            onPointerCancel={release}
            onKeyDown={(event) => {
              if (event.key === "Escape" && listening) {
                event.preventDefault()
                event.stopPropagation()
                running.current?.cancel()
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
        <TooltipContent>
          {problem ?? "Hold to talk, or press once to start and again to stop. Audio stays here."}
        </TooltipContent>
      </Tooltip>
    </>
  )
}
