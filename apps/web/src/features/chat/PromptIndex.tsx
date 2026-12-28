import { cn } from "cn"
import {
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useMessageScrollerVisibility } from "@/components/ui/message-scroller"
import { ScrollArea } from "@/components/ui/scroll-area"
import { type IndexedPrompt, promptsIn, replyOf, windowAround } from "./prompts.ts"
import type { TranscriptItem } from "./turns.ts"
import { useJumpToItem } from "./useJumpToItem.ts"

const MAX_PIXELS = 20
const OPEN_DELAY_MS = 120
const CLOSE_DELAY_MS = 200

interface Pointed {
  readonly id: string
  readonly at: "pixels" | "list"
}

export function PromptIndex({
  viewport,
  items,
  working,
  earlier,
  bottomInset,
}: {
  readonly viewport: HTMLElement | null
  readonly items: ReadonlyArray<TranscriptItem>
  readonly working: boolean
  readonly earlier?: ReactNode
  readonly bottomInset: number
}) {
  const prompts = useMemo(() => promptsIn(items), [items])
  if (prompts.length < 2) return null
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-12 z-10 flex items-center [container:index/size]"
      style={{ bottom: bottomInset }}
    >
      <Index viewport={viewport} prompts={prompts} working={working} earlier={earlier} />
    </div>
  )
}

function Index({
  viewport,
  prompts,
  working,
  earlier,
}: {
  readonly viewport: HTMLElement | null
  readonly prompts: ReadonlyArray<IndexedPrompt>
  readonly working: boolean
  readonly earlier: ReactNode
}) {
  const { currentAnchorId, visibleMessageIds } = useMessageScrollerVisibility()
  const jump = useJumpToItem(viewport)
  const [open, setOpen] = useState(false)
  const [pointed, setPointed] = useState<Pointed>()
  const nav = useRef<HTMLElement>(null)
  const touched = useRef(false)
  const inside = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && nav.current?.contains(event.target)) return
      setOpen(false)
    }
    document.addEventListener("pointerdown", onPointerDown)
    return () => document.removeEventListener("pointerdown", onPointerDown)
  }, [open])

  const onScreen = new Set(visibleMessageIds)
  if (currentAnchorId !== null) onScreen.add(currentAnchorId)
  const current = Math.max(
    0,
    prompts.findIndex((prompt) => onScreen.has(prompt.id)),
  )
  const { start, end } = windowAround(prompts.length, current, MAX_PIXELS)

  const settle = (next: boolean, delay: number) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      setOpen(next)
      if (!next) setPointed(undefined)
    }, delay)
  }
  const go = (id: string) => {
    jump(id)
    if (touched.current) setOpen(false)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && open) {
      event.preventDefault()
      setOpen(false)
      return
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    const group =
      event.target instanceof Element ? event.target.closest("[data-index-stops]") : null
    const stops = [...(group?.querySelectorAll<HTMLElement>("button[data-stop]") ?? [])]
    stops[stops.findIndex((stop) => stop === event.target) + step]?.focus()
  }

  return (
    <nav
      ref={nav}
      aria-label="Prompts in this thread"
      className="pointer-events-auto relative shrink-0 @[52.5rem]/index:ml-2.5"
      onPointerDownCapture={(event: PointerEvent) => {
        touched.current = event.pointerType === "touch"
      }}
      onPointerMove={(event) => {
        if (event.pointerType === "touch" || inside.current) return
        inside.current = true
        settle(true, OPEN_DELAY_MS)
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "touch") return
        inside.current = false
        settle(false, CLOSE_DELAY_MS)
      }}
      onFocus={(event: FocusEvent) => {
        if (event.target.matches(":focus-visible")) setOpen(true)
      }}
      onBlur={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpen(false)
      }}
      onKeyDown={onKeyDown}
    >
      <div
        data-index-stops
        onWheel={(event) => {
          nav.current
            ?.querySelector("[data-slot=scroll-area-viewport]")
            ?.scrollBy({ top: event.deltaY })
        }}
        className={cn(
          "flex max-h-[100cqh] flex-col overflow-hidden",
          start > 0 && "mask-t-from-75%",
          end < prompts.length && "mask-b-from-75%",
        )}
      >
        {prompts.slice(start, end).map((prompt, index) => (
          <button
            key={prompt.id}
            type="button"
            data-stop
            tabIndex={start + index === current ? 0 : -1}
            aria-label={`Go to: ${prompt.title}`}
            aria-current={onScreen.has(prompt.id) ? "true" : undefined}
            className="group/pixel flex h-3 w-4 shrink-0 items-center justify-center outline-none @[52.5rem]/index:w-8"
            onPointerEnter={() => setPointed({ id: prompt.id, at: "pixels" })}
            onFocus={() => setPointed({ id: prompt.id, at: "pixels" })}
            onClick={() => {
              if (touched.current && !open) setOpen(true)
              else go(prompt.id)
            }}
          >
            <Pixel
              lit={onScreen.has(prompt.id)}
              className={cn(
                "group-focus-visible/pixel:ring-2 group-focus-visible/pixel:ring-ring",
                pointed?.id === prompt.id && "scale-150 bg-foreground",
              )}
            />
          </button>
        ))}
      </div>
      {open && (
        <div className="absolute top-1/2 left-full z-10 -translate-y-1/2 pl-1">
          <PromptList
            prompts={prompts}
            current={prompts[current]?.id}
            pointed={pointed}
            working={working}
            earlier={earlier}
            onPoint={(id) => setPointed({ id, at: "list" })}
            onGo={go}
          />
        </div>
      )}
    </nav>
  )
}

function Pixel({ lit, className }: { readonly lit: boolean; readonly className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-1.5 shrink-0 transition-[scale,background-color] duration-150 motion-reduce:transition-none",
        lit ? "bg-foreground" : "bg-foreground/25",
        className,
      )}
    />
  )
}

function PromptList({
  prompts,
  current,
  pointed,
  working,
  earlier,
  onPoint,
  onGo,
}: {
  readonly prompts: ReadonlyArray<IndexedPrompt>
  readonly current: string | undefined
  readonly pointed: Pointed | undefined
  readonly working: boolean
  readonly earlier: ReactNode
  readonly onPoint: (id: string) => void
  readonly onGo: (id: string) => void
}) {
  const list = useRef<HTMLOListElement>(null)
  const replies = useMemo(() => prompts.map(replyOf), [prompts])
  const followed =
    pointed === undefined ? current : pointed.at === "pixels" ? pointed.id : undefined
  useEffect(() => {
    if (followed === undefined) return
    list.current
      ?.querySelector(`[data-prompt="${CSS.escape(followed)}"]`)
      ?.scrollIntoView({ block: "nearest" })
  }, [followed])
  return (
    <div className="w-80 max-w-[calc(100cqw-3rem)] animate-in border bg-popover p-1 shadow-lg duration-150 fade-in-0 smooth-20 slide-in-from-left-1 motion-reduce:animate-none dark:border-border/50">
      <ScrollArea
        className="*:data-[slot=scroll-area-scrollbar]:hidden"
        viewportClassName="overscroll-contain max-h-[min(26rem,calc(100cqh-1rem))] scroll-fade-y [--scroll-fade-size:1.5rem]"
      >
        {earlier}
        <ol ref={list} data-index-stops className="flex flex-col">
          {prompts.map((prompt, index) => {
            const reply = replies[index]
            const running = working && index === prompts.length - 1
            return (
              <li
                key={prompt.id}
                data-prompt={prompt.id}
                className="scroll-my-6 border-border/50 py-1 not-first:border-t"
                onPointerEnter={() => onPoint(prompt.id)}
              >
                <button
                  type="button"
                  data-stop
                  className={cn(
                    "flex w-full flex-col gap-0.5 rounded-xl px-2.5 py-1.5 text-left outline-none focus-visible:bg-foreground/10",
                    pointed?.id === prompt.id && "bg-foreground/8",
                  )}
                  onClick={() => onGo(prompt.id)}
                >
                  <span className="w-full truncate text-2sm font-medium">{prompt.title}</span>
                  {running ? (
                    <span className="text-xs text-info">Working</span>
                  ) : (
                    reply !== undefined && (
                      <span className="line-clamp-2 text-xs text-muted-foreground">{reply}</span>
                    )
                  )}
                </button>
              </li>
            )
          })}
        </ol>
      </ScrollArea>
    </div>
  )
}
