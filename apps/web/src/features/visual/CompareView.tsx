import { useAtomValue } from "@effect/atom-react"
import {
  type Capture,
  type CaptureFrame,
  type CaptureRect,
  type CaptureRole,
  comparePixels,
  frameMismatches,
  MAX_CAPTURE_MASKS,
  maskUrl,
  type SessionId,
  type VisualEvidence,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Camera, ImageUp, Trash2, TriangleAlert, Undo2 } from "lucide-react"
import {
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react"
import { Choice } from "@/components/Choice"
import { InlineError } from "@/components/InlineError"
import { Pills } from "@/components/Pills"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { pngSize, toBase64 } from "@/features/browser/agentActions"
import { imageFile } from "@/features/browser/capture"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import {
  addCaptureAtom,
  captureImageAtom,
  type PageStage,
  removeCaptureAtom,
  setMasksAtom,
} from "./atoms.ts"
import { type CapturePair, changedShare, errorsIn, pairsOf } from "./pairs.ts"

type Mode = "side" | "overlay" | "difference"

const MODES: ReadonlyArray<{ readonly value: Mode; readonly label: string }> = [
  { value: "side", label: "Side by side" },
  { value: "overlay", label: "Overlay" },
  { value: "difference", label: "Difference" },
]

const bytesOf = async (file: File) => new Uint8Array(await file.arrayBuffer())

export function CompareView({
  sessionId,
  evidence,
  stage,
  initial,
}: {
  readonly sessionId: SessionId
  readonly evidence: VisualEvidence
  readonly stage: PageStage | undefined
  readonly initial: string | undefined
}) {
  const pairs = pairsOf(evidence.captures)
  const [chosen, setChosen] = useState(initial)
  const pair = pairs.find((each) => each.id === chosen) ?? pairs[0]
  const add = useAction(addCaptureAtom)
  const remove = useAction(removeCaptureAtom)
  const [taking, setTaking] = useState(false)
  const [trouble, setTrouble] = useState<string>()
  const reactivityKeys = [keys.evidence(sessionId), keys.replay(sessionId)]

  const save = async (
    role: CaptureRole,
    pairId: string,
    label: string,
    picture: {
      readonly file: File
      readonly frame: CaptureFrame
      readonly manual: boolean
      readonly consoleErrors: number
      readonly networkErrors: number
    },
  ) => {
    const { file, ...rest } = picture
    const exit = await add.run({
      payload: {
        sessionId,
        capture: {
          pairId,
          role,
          label: label.slice(0, 200),
          ...rest,
          image: { name: file.name, data: toBase64(await bytesOf(file)) },
        },
      },
      reactivityKeys,
    })
    if (Exit.isSuccess(exit)) setChosen(pairId)
  }

  const take = async (role: "before" | "after", of?: CapturePair) => {
    if (stage === undefined) return
    setTaking(true)
    setTrouble(undefined)
    try {
      const earlier = role === "after" ? of?.before : undefined
      if (earlier !== undefined) await stage.match(earlier.frame)
      const { png, ...shot } = await stage.capture()
      const frame = { ...shot.frame, url: maskUrl(shot.frame.url) }
      await save(role, of?.id ?? crypto.randomUUID(), of?.label ?? frame.url, {
        ...shot,
        frame,
        file: await imageFile(png, role),
        manual: false,
      })
    } catch (cause) {
      setTrouble(cause instanceof Error ? cause.message : "The page could not be captured.")
    } finally {
      setTaking(false)
    }
  }

  const upload = async (role: "before" | "after", file: File, of?: CapturePair) => {
    setTrouble(undefined)
    const size = await sizeOf(file)
    if (size === undefined) return setTrouble("This file is not a picture that can be shown.")
    await save(role, of?.id ?? crypto.randomUUID(), of?.label ?? file.name, {
      file,
      manual: true,
      consoleErrors: 0,
      networkErrors: 0,
      frame: { url: of?.before?.frame.url ?? "", ...size, scale: 1, scrollX: 0, scrollY: 0 },
    })
  }

  const busy = taking || add.pending
  const error = trouble ?? add.error ?? remove.error
  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-2 p-1.5">
        {pairs.length > 1 && pair !== undefined && (
          <Choice
            label="Pictures"
            className="max-w-72"
            value={pair.id}
            onChange={setChosen}
            options={pairs.map((each) => ({
              value: each.id,
              label: `${each.label || "Pictures"}, ${new Date(
                (each.after ?? each.before)?.createdAt ?? 0,
              ).toLocaleString()}`,
            }))}
          />
        )}
        <span className="ml-auto flex flex-wrap items-center gap-1.5">
          {busy && <Spinner />}
          {pair !== undefined && (
            <TakeButtons
              label={pair.after === undefined ? "Take the after" : "Take the after again"}
              stage={stage}
              busy={busy}
              onTake={() => void take("after", pair)}
              onFile={(file) => void upload("after", file, pair)}
            />
          )}
          <TakeButtons
            label="Take a before"
            stage={stage}
            busy={busy}
            onTake={() => void take("before")}
            onFile={(file) => void upload("before", file)}
          />
        </span>
      </div>
      {error !== undefined && <InlineError className="px-3 pb-2">{error}</InlineError>}
      {pair === undefined ? (
        <p className="px-4 py-10 text-center text-2sm text-pretty text-muted-foreground">
          Take a picture before the change and one after it. Humanity opens the same page at the
          same size and scroll position for the second one.
          {stage === undefined &&
            " Taking pictures needs a page open in the desktop app's Browser. You can add your own instead."}
        </p>
      ) : (
        <PairView
          key={`${pair.before?.id}:${pair.after?.id}`}
          sessionId={sessionId}
          pair={pair}
          onRemove={async () => {
            for (const capture of evidence.captures.filter((each) => each.pairId === pair.id)) {
              await remove.run({ payload: { sessionId, captureId: capture.id }, reactivityKeys })
            }
          }}
        />
      )}
    </div>
  )
}

const sizeOf = async (file: File) => {
  const known = pngSize(await bytesOf(file))
  if (known !== undefined) return known
  try {
    const bitmap = await createImageBitmap(file)
    const size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return size
  } catch {
    return undefined
  }
}

function TakeButtons({
  label,
  stage,
  busy,
  onTake,
  onFile,
}: {
  readonly label: string
  readonly stage: PageStage | undefined
  readonly busy: boolean
  readonly onTake: () => void
  readonly onFile: (file: File) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <span className="flex items-center">
      {stage !== undefined && (
        <Button size="sm" variant="outline" disabled={busy} onClick={onTake}>
          <Camera />
          {label}
        </Button>
      )}
      <Button
        size={stage === undefined ? "sm" : "icon-sm"}
        variant={stage === undefined ? "outline" : "ghost"}
        disabled={busy}
        aria-label={`${label} from a file`}
        title={`${label} from a file`}
        onClick={() => input.current?.click()}
      >
        <ImageUp />
        {stage === undefined && label.replace("Take", "Add")}
      </Button>
      <input
        ref={input}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ""
          if (file !== undefined) onFile(file)
        }}
      />
    </span>
  )
}

const useImage = (sessionId: SessionId, capture: Capture | undefined) => {
  const key = JSON.stringify({ sessionId, captureId: capture?.id ?? "" })
  const result = useAtomValue(captureImageAtom(key))
  const [image, setImage] = useState<HTMLImageElement>()
  const data = AsyncResult.isSuccess(result) ? result.value : undefined
  const failed = AsyncResult.isFailure(result)
  useEffect(() => {
    if (data === undefined) return
    let current = true
    const element = new Image()
    element.onload = () => current && setImage(element)
    // The bytes say what they are, so the browser does not need the right type here.
    element.src = `data:image/png;base64,${data}`
    return () => {
      current = false
    }
  }, [data])
  const wanted = capture !== undefined
  return useMemo(
    () => (wanted ? { image, failed } : { image: undefined, failed: false }),
    [wanted, image, failed],
  )
}

const pixelsOf = (image: HTMLImageElement): ImageData | undefined => {
  const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight)
  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (context === null) return undefined
  context.drawImage(image, 0, 0)
  return context.getImageData(0, 0, canvas.width, canvas.height)
}

function PairView({
  sessionId,
  pair,
  onRemove,
}: {
  readonly sessionId: SessionId
  readonly pair: CapturePair
  readonly onRemove: () => Promise<void>
}) {
  const { before, after } = pair
  const first = useImage(sessionId, before)
  const second = useImage(sessionId, after)
  const [mode, setMode] = useState<Mode>("side")
  const [blend, setBlend] = useState(50)
  const [masks, setMasks] = useState(before?.masks ?? after?.masks ?? [])
  const saveMasks = useAction(setMasksAtom)
  const [result, setResult] = useState<{ readonly changed: number; readonly compared: number }>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const slider = useId()
  const mismatches =
    before === undefined || after === undefined ? [] : frameMismatches(before.frame, after.frame)
  const manual = before?.manual === true || after?.manual === true

  useEffect(() => {
    const element = canvas.current
    if (mode !== "difference" || element === null) return
    const { image: from } = first
    const { image: to } = second
    if (from === undefined || to === undefined) return
    const frame = requestAnimationFrame(() => {
      const a = pixelsOf(from)
      const b = pixelsOf(to)
      if (a === undefined || b === undefined) return
      const compared = comparePixels(a, b, masks)
      const { width, height, data } = compared.image
      element.width = width
      element.height = height
      const shown = new ImageData(width, height)
      shown.data.set(data)
      element.getContext("2d")?.putImageData(shown, 0, 0)
      setResult({ changed: compared.changed, compared: compared.compared })
    })
    return () => cancelAnimationFrame(frame)
  }, [mode, first, second, masks])

  const change = (next: ReadonlyArray<CaptureRect>) => {
    setMasks(next)
    void saveMasks.run({
      payload: { sessionId, pairId: pair.id, masks: next },
      reactivityKeys: [keys.evidence(sessionId)],
    })
  }

  // A phone's picture is not blown up to the width of the panel.
  const maxWidth = after?.frame.width
  const picture = (capture: Capture | undefined, side: typeof first, name: string) => (
    <figure className="flex min-w-0 flex-col gap-1.5">
      <figcaption className="text-2sm">
        <span className="font-medium">{name}</span>
        {capture !== undefined && (
          <span className="text-muted-foreground">
            {" "}
            {capture.frame.width}×{capture.frame.height}
            {capture.manual ? ", added by hand" : `, ${errorsIn(capture)}`}
          </span>
        )}
      </figcaption>
      {capture === undefined ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-2sm text-muted-foreground">
          Not taken yet
        </p>
      ) : side.failed ? (
        <p className="rounded-lg border border-dashed py-10 text-center text-2sm text-muted-foreground">
          The picture is gone.
        </p>
      ) : side.image === undefined ? (
        <Spinner />
      ) : (
        <img
          src={side.image.src}
          alt={`${name}: ${capture.label}`}
          className="w-full rounded-lg border"
          style={{ maxWidth: capture.frame.width }}
        />
      )}
    </figure>
  )

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-1.5 pb-2">
        <Pills label="Show" value={mode} onChange={setMode} options={MODES} />
        {mode === "overlay" && (
          <label htmlFor={slider} className="flex items-center gap-2 text-2sm">
            Before
            <input
              id={slider}
              type="range"
              min={0}
              max={100}
              value={blend}
              onChange={(event) => setBlend(Number(event.target.value))}
            />
            After
          </label>
        )}
        {mode === "difference" && masks.length > 0 && (
          <Button size="xs" variant="muted" onClick={() => change(masks.slice(0, -1))}>
            <Undo2 />
            Remove the last mask
          </Button>
        )}
        <Button size="xs" variant="muted" className="ml-auto" onClick={() => void onRemove()}>
          <Trash2 />
          Delete these pictures
        </Button>
      </div>
      {(mismatches.length > 0 || manual) && before !== undefined && after !== undefined && (
        <p className="flex items-start gap-1.5 px-3 pb-2 text-xs text-warning">
          <TriangleAlert className="mt-px size-3.5 shrink-0" />
          {mismatches.length > 0
            ? `These were not taken the same way, so a difference may not come from the change: ${mismatches.join(". ")}.`
            : "At least one was added by hand, so Humanity can't tell whether they show the same page and size."}
        </p>
      )}
      {saveMasks.error !== undefined && (
        <InlineError className="px-3 pb-2">{saveMasks.error}</InlineError>
      )}
      <ScrollArea className="min-h-0 flex-1 border-t border-(--frame)" viewportClassName="p-3">
        {mode === "side" ? (
          <div className="grid gap-4 @lg:grid-cols-2">
            {picture(before, first, "Before")}
            {picture(after, second, "After")}
          </div>
        ) : first.image === undefined || second.image === undefined ? (
          <p className="py-10 text-center text-2sm text-muted-foreground">
            {before === undefined || after === undefined
              ? "This needs both a before and an after."
              : "Loading…"}
          </p>
        ) : mode === "overlay" ? (
          <div className="relative" style={{ maxWidth }}>
            <img src={first.image.src} alt="Before" className="w-full rounded-lg border" />
            <img
              src={second.image.src}
              alt="After, on top of it"
              className="absolute top-0 left-0 w-full rounded-lg border"
              style={{ opacity: blend / 100 }}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <p role="status" className="text-2sm">
              {result === undefined ? "Comparing…" : changedShare(result.changed, result.compared)}{" "}
              <span className="text-muted-foreground">
                Drag over what always differs, such as a clock, to leave it out.
              </span>
            </p>
            <MaskArea
              maxWidth={maxWidth}
              disabled={masks.length >= MAX_CAPTURE_MASKS}
              onMask={(mask) => change([...masks, mask])}
            >
              <canvas ref={canvas} className="block w-full rounded-lg border" />
            </MaskArea>
          </div>
        )}
      </ScrollArea>
    </>
  )
}

function MaskArea({
  maxWidth,
  disabled,
  onMask,
  children,
}: {
  readonly maxWidth: number | undefined
  readonly disabled: boolean
  readonly onMask: (mask: CaptureRect) => void
  readonly children: ReactNode
}) {
  const [drag, setDrag] = useState<CaptureRect>()
  const start = useRef<{ readonly x: number; readonly y: number }>(undefined)
  const at = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.min(Math.max(event.clientX - box.left, 0), box.width),
      y: Math.min(Math.max(event.clientY - box.top, 0), box.height),
    }
  }
  return (
    <div
      className={cn("relative touch-none", !disabled && "cursor-crosshair")}
      style={{ maxWidth }}
      onPointerDown={(event) => {
        if (disabled) return
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = at(event)
      }}
      onPointerMove={(event) => {
        const from = start.current
        if (from === undefined) return
        const to = at(event)
        setDrag({
          x: Math.min(from.x, to.x),
          y: Math.min(from.y, to.y),
          width: Math.abs(from.x - to.x),
          height: Math.abs(from.y - to.y),
        })
      }}
      onPointerUp={(event) => {
        start.current = undefined
        setDrag(undefined)
        const element = event.currentTarget.querySelector("canvas")
        if (drag === undefined || element === null || drag.width < 4 || drag.height < 4) return
        const scale = element.width / element.getBoundingClientRect().width
        onMask({
          x: Math.floor(drag.x * scale),
          y: Math.floor(drag.y * scale),
          width: Math.ceil(drag.width * scale),
          height: Math.ceil(drag.height * scale),
        })
      }}
      onPointerCancel={() => {
        start.current = undefined
        setDrag(undefined)
      }}
    >
      {children}
      {drag !== undefined && (
        <div
          className="pointer-events-none absolute border-2 border-primary bg-primary/20"
          style={{ left: drag.x, top: drag.y, width: drag.width, height: drag.height }}
        />
      )}
    </div>
  )
}
