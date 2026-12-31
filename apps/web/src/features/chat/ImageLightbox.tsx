import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  ImageOff,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { IconButton } from "@/components/IconButton"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { requestOpenFile } from "@/features/files/openRequest"
import { cn } from "cn"
import {
  type Gallery,
  galleryAround,
  type GalleryImage,
  imageKey,
  type PlacedImage,
} from "./imageGallery.ts"
import { useImageSrc } from "./imageSource.ts"
import { fitScale, IMAGE_MARGIN, type Size, toggledZoom, wheelZoom } from "./imageZoom.ts"
import { EASE_OUT, prefersReducedMotion, SLOW_MS } from "@/lib/motion"

const placedImages = new Map<Element, GalleryImage>()

const placeOf = (element: Element, image: GalleryImage): PlacedImage => ({
  image,
  group: element.closest("[data-image-group]"),
})

const galleryAt = (element: Element | null, image: GalleryImage): Gallery => {
  const scope = element?.closest("[data-chat-images]")
  if (element === null || scope == null) return { images: [image], index: 0 }
  const selected = placeOf(element, image)
  const placed = [...placedImages]
    .filter(([each]) => scope.contains(each))
    .sort(([a], [b]) =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) === 0 ? 1 : -1,
    )
    .map(([each, known]) => (each === element ? selected : placeOf(each, known)))
  return galleryAround(placed, selected)
}

const loadBlobAsPng = async (src: string): Promise<Blob> => {
  const response = await fetch(src)
  const blob = await response.blob()
  if (blob.type === "image/png") return blob
  const bitmap = await createImageBitmap(blob)
  try {
    const canvas = document.createElement("canvas")
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext("2d")
    if (ctx === null) return blob
    ctx.drawImage(bitmap, 0, 0)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (converted) => (converted ? resolve(converted) : reject(new Error("Could not encode PNG"))),
        "image/png",
      ),
    )
  } finally {
    bitmap.close()
  }
}

export const canCopyImageToClipboard = (): boolean =>
  typeof navigator !== "undefined" &&
  typeof navigator.clipboard?.write === "function" &&
  typeof ClipboardItem !== "undefined"

export const copyImageToClipboard = async (src: string): Promise<boolean> => {
  if (!canCopyImageToClipboard()) return false
  try {
    const png = await loadBlobAsPng(src)
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })])
    return true
  } catch {
    return false
  }
}

export const downloadImage = (src: string, filename: string): void => {
  const anchor = document.createElement("a")
  anchor.href = src
  anchor.download = filename
  anchor.rel = "noopener"
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
}

const LightboxContext = createContext<((gallery: Gallery) => void) | null>(null)

export const useGalleryImage = (image: GalleryImage | undefined) => {
  const openLightbox = useContext(LightboxContext)
  const placed = useRef<Element | null>(null)
  const ref = useCallback(
    (element: Element | null) => {
      if (element === null) return
      placed.current = element
      if (image !== undefined) placedImages.set(element, image)
      return () => {
        placed.current = null
        placedImages.delete(element)
      }
    },
    [image],
  )
  const open = useMemo(
    () =>
      openLightbox === null || image === undefined
        ? undefined
        : () => openLightbox(galleryAt(placed.current, image)),
    [image, openLightbox],
  )
  return { ref, open }
}

export function ImageLightboxProvider({ children }: { readonly children: ReactNode }) {
  const [shown, setShown] = useState<{ gallery: Gallery; open: boolean; turn: number }>()
  const show = useCallback(
    (gallery: Gallery) =>
      setShown((last) => ({ gallery, open: true, turn: (last?.turn ?? 0) + 1 })),
    [],
  )
  const close = useCallback(
    () => setShown((last) => (last === undefined ? last : { ...last, open: false })),
    [],
  )
  return (
    <LightboxContext.Provider value={show}>
      {children}
      {shown !== undefined && (
        <ImageLightboxDialog
          key={shown.turn}
          gallery={shown.gallery}
          open={shown.open}
          onClose={close}
        />
      )}
    </LightboxContext.Provider>
  )
}

export function CopyImageButton({
  src,
  ...props
}: { readonly src: string } & Pick<ComponentProps<typeof IconButton>, "size" | "className">) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1800)
    return () => window.clearTimeout(timer)
  }, [copied])
  if (!canCopyImageToClipboard()) return null
  return (
    <IconButton
      variant="ghost"
      label={copied ? "Copied" : "Copy image"}
      onClick={() => void copyImageToClipboard(src).then(setCopied)}
      {...props}
    >
      {copied ? <Check /> : <Copy />}
    </IconButton>
  )
}

function Preload({ image }: { readonly image: GalleryImage }) {
  useImageSrc(image)
  return null
}

function ImageLightboxDialog({
  gallery: { images, index: start },
  open: shown,
  onClose,
}: {
  readonly gallery: Gallery
  readonly open: boolean
  readonly onClose: () => void
}) {
  const [index, setIndex] = useState(start)
  const image = images[index]
  if (image === undefined) return null
  const step = (delta: -1 | 1) =>
    setIndex((current) => (current + delta + images.length) % images.length)

  return (
    <Dialog
      open={shown}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        overlayClassName="bg-black/80 backdrop-blur-sm"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
        }}
        onKeyDown={(event) => {
          if (images.length <= 1) return
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
          event.preventDefault()
          step(event.key === "ArrowLeft" ? -1 : 1)
        }}
        className="flex h-[90vh] max-h-[90vh] w-[92vw] max-w-[92vw] flex-col gap-0 overflow-hidden border-white/10 bg-zinc-950/95 p-0 text-zinc-100 shadow-2xl sm:max-w-[92vw]"
      >
        <LightboxImage
          image={image}
          position={images.length > 1 ? `${index + 1} / ${images.length}` : undefined}
          onClose={onClose}
        />
        {images.length > 1 && (
          <>
            {[index - 1, index + 1].map((at) => {
              const near = images[(at + images.length) % images.length]
              return near === undefined ? null : <Preload key={at} image={near} />
            })}
            <IconButton
              variant="ghost"
              size="icon"
              label="Previous image"
              onClick={() => step(-1)}
              className="absolute top-1/2 left-6 z-10 -translate-y-1/2 rounded-full border border-white/10 bg-zinc-900/80 text-zinc-100 backdrop-blur-sm hover:bg-zinc-800 hover:text-white"
            >
              <ChevronLeft className="size-5" />
            </IconButton>
            <IconButton
              variant="ghost"
              size="icon"
              label="Next image"
              onClick={() => step(1)}
              className="absolute top-1/2 right-6 z-10 -translate-y-1/2 rounded-full border border-white/10 bg-zinc-900/80 text-zinc-100 backdrop-blur-sm hover:bg-zinc-800 hover:text-white"
            >
              <ChevronRight className="size-5" />
            </IconButton>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function LightboxImage({
  image,
  position,
  onClose,
}: {
  readonly image: GalleryImage
  readonly position: string | undefined
  readonly onClose: () => void
}) {
  const loaded = useImageSrc(image)
  const [broken, setBroken] = useState<string>()
  const [size, setSize] = useState<Size | null>(null)
  const [zoom, setZoom] = useState<number | null>(null)
  const [view, setView] = useState<Size>({ w: 0, h: 0 })
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null)
  const picture = useRef<HTMLImageElement>(null)
  const held = useRef<{ x: number; y: number; atX: number; atY: number } | null>(null)
  const zoomedFrom = useRef<DOMRect | null>(null)
  const dragged = useRef(false)
  const grabbed = useRef({ x: 0, y: 0 })
  const src = loaded.status === "ready" && loaded.src !== broken ? loaded.src : undefined
  const path = image.source._tag === "workspace" ? image.source.path : undefined
  const fit = size === null ? 1 : fitScale(size, view)
  const scale = zoom ?? fit

  const hold = useCallback((x: number, y: number) => {
    const box = picture.current?.getBoundingClientRect()
    if (box === undefined || box.width === 0 || box.height === 0) return
    held.current = { x, y, atX: (x - box.left) / box.width, atY: (y - box.top) / box.height }
  }, [])

  useLayoutEffect(() => {
    const point = held.current
    const box = picture.current?.getBoundingClientRect()
    held.current = null
    if (point === null || box === undefined || viewport === null) return
    const from = zoomedFrom.current
    zoomedFrom.current = null
    viewport.scrollBy(
      box.left + point.atX * box.width - point.x,
      box.top + point.atY * box.height - point.y,
    )
    const now = picture.current?.getBoundingClientRect()
    if (from === null || now === undefined || now.width === 0 || prefersReducedMotion()) return
    picture.current?.animate(
      {
        transformOrigin: ["0 0", "0 0"],
        transform: [
          `translate(${from.left - now.left}px, ${from.top - now.top}px) scale(${from.width / now.width})`,
          "none",
        ],
      },
      { duration: SLOW_MS, easing: EASE_OUT },
    )
  }, [scale, viewport])

  useEffect(() => {
    if (viewport === null) return
    const observer = new ResizeObserver(() =>
      setView({ w: viewport.clientWidth, h: viewport.clientHeight }),
    )
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [viewport])

  useEffect(() => {
    if (viewport === null) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      hold(event.clientX, event.clientY)
      setZoom((current) => wheelZoom(current, fit, event.deltaY))
    }
    viewport.addEventListener("wheel", onWheel, { passive: false })
    return () => viewport.removeEventListener("wheel", onWheel)
  }, [fit, hold, viewport])

  const toggle = (x: number, y: number) => {
    hold(x, y)
    zoomedFrom.current = picture.current?.getBoundingClientRect() ?? null
    setZoom((current) => toggledZoom(current, fit))
  }

  const title = image.alt || image.downloadName
  const meta = [
    image.subtitle && image.subtitle !== title ? image.subtitle : undefined,
    size !== null && src !== undefined ? `${size.w}×${size.h}` : undefined,
    position,
  ]
    .filter((part): part is string => part !== undefined)
    .join(" · ")

  return (
    <>
      <DialogTitle className="sr-only">{title}</DialogTitle>
      <div className="flex shrink-0 items-center gap-2 border-b border-white/10 px-4 py-2.5">
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="truncate text-sm font-medium text-zinc-100">{title}</span>
          {meta !== "" && (
            <span className="shrink-0 truncate font-mono text-xs text-zinc-400">{meta}</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {path !== undefined && (
            <IconButton
              variant="ghost"
              size="icon-sm"
              className="text-zinc-300 hover:bg-white/10 hover:text-white"
              label="Open in Files"
              onClick={() => {
                requestOpenFile(image.sessionId, path)
                onClose()
              }}
            >
              <FileCode2 className="size-4" />
            </IconButton>
          )}
          {src !== undefined && (
            <CopyImageButton
              key={imageKey(image)}
              src={src}
              size="icon-sm"
              className="text-zinc-300 hover:bg-white/10 hover:text-white"
            />
          )}
          {src !== undefined && (
            <>
              <IconButton
                variant="ghost"
                size="icon-sm"
                className="text-zinc-300 hover:bg-white/10 hover:text-white"
                label="Save image"
                onClick={() => downloadImage(src, image.downloadName)}
              >
                <Download className="size-4" />
              </IconButton>
              <IconButton
                variant="ghost"
                size="icon-sm"
                className="text-zinc-300 hover:bg-white/10 hover:text-white"
                label={zoom !== null ? "Fit to window" : fit < 1 ? "Actual size" : "Zoom in"}
                onClick={() => {
                  const box = viewport?.getBoundingClientRect()
                  if (box !== undefined) toggle(box.left + box.width / 2, box.top + box.height / 2)
                }}
              >
                {zoom !== null ? <ZoomOut className="size-4" /> : <ZoomIn className="size-4" />}
              </IconButton>
            </>
          )}
          <IconButton
            variant="ghost"
            size="icon-sm"
            className="text-zinc-300 hover:bg-white/10 hover:text-white"
            label="Close"
            onClick={onClose}
          >
            <X className="size-4" />
          </IconButton>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <ScrollArea
          orientation="both"
          className="min-h-0 flex-1"
          viewportProps={{ ref: setViewport }}
        >
          <div
            className="grid w-max place-items-center"
            style={{ minWidth: view.w, minHeight: view.h, padding: IMAGE_MARGIN }}
          >
            <img
              ref={picture}
              src={src}
              alt={title}
              draggable={false}
              onError={() => setBroken(src)}
              onLoad={(event) => {
                const { naturalWidth, naturalHeight } = event.currentTarget
                const next = { w: naturalWidth || 300, h: naturalHeight || 150 }
                if (next.w === size?.w && next.h === size.h) return
                setSize(next)
                setZoom(null)
              }}
              onPointerDown={(event) => {
                dragged.current = false
                if (zoom === null || event.button !== 0 || event.pointerType !== "mouse") return
                grabbed.current = { x: event.clientX, y: event.clientY }
                event.currentTarget.setPointerCapture(event.pointerId)
              }}
              onPointerMove={(event) => {
                if (viewport === null || !event.currentTarget.hasPointerCapture(event.pointerId))
                  return
                const { x, y } = grabbed.current
                if (event.clientX === x && event.clientY === y) return
                dragged.current = true
                grabbed.current = { x: event.clientX, y: event.clientY }
                viewport.scrollBy(x - event.clientX, y - event.clientY)
              }}
              onClick={(event) => {
                if (!dragged.current) toggle(event.clientX, event.clientY)
              }}
              style={size === null ? undefined : { width: size.w * scale, height: size.h * scale }}
              className={cn(
                "max-w-none rounded-md object-contain shadow-2xl outline outline-white/10 select-none",
                zoom === null ? "cursor-zoom-in" : "cursor-grab active:cursor-grabbing",
                (src === undefined || size === null) && "invisible",
              )}
            />
          </div>
        </ScrollArea>
        {src === undefined && (
          <div className="absolute inset-0 grid place-items-center text-sm text-zinc-400">
            {loaded.status === "loading" ? (
              <Spinner className="size-5" />
            ) : (
              <p className="flex items-center gap-2">
                <ImageOff className="size-4 shrink-0" aria-hidden />
                Image unavailable
              </p>
            )}
          </div>
        )}
      </div>
    </>
  )
}
