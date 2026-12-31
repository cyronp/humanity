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
  useMemo,
  useRef,
  useState,
} from "react"
import { IconButton } from "@/components/IconButton"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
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
  const [gallery, setGallery] = useState<Gallery | null>(null)
  const close = useCallback(() => setGallery(null), [])
  return (
    <LightboxContext.Provider value={setGallery}>
      {children}
      {gallery !== null && <ImageLightboxDialog gallery={gallery} onClose={close} />}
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

function ImageLightboxDialog({
  gallery: { images, index: start },
  onClose,
}: {
  readonly gallery: Gallery
  readonly onClose: () => void
}) {
  const [index, setIndex] = useState(start)
  const image = images[index]
  if (image === undefined) return null
  const step = (delta: -1 | 1) =>
    setIndex((current) => (current + delta + images.length) % images.length)

  return (
    <Dialog
      open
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
          key={imageKey(image)}
          image={image}
          position={images.length > 1 ? `${index + 1} / ${images.length}` : undefined}
          onClose={onClose}
        />
        {images.length > 1 && (
          <>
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
  const [broken, setBroken] = useState(false)
  const [zoomed, setZoomed] = useState(false)
  const [size, setSize] = useState<{ readonly w: number; readonly h: number } | null>(null)
  const src = loaded.status === "ready" && !broken ? loaded.src : undefined
  const path = image.source._tag === "workspace" ? image.source.path : undefined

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
                label={zoomed ? "Fit to window" : "Actual size"}
                onClick={() => setZoomed((current) => !current)}
              >
                {zoomed ? <ZoomOut className="size-4" /> : <ZoomIn className="size-4" />}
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

      <div className="flex min-h-0 flex-1 overflow-auto p-6">
        {src !== undefined ? (
          <img
            src={src}
            alt={title}
            onError={() => setBroken(true)}
            onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
              setSize({ w: naturalWidth, h: naturalHeight })
            }
            onClick={() => setZoomed((current) => !current)}
            className={cn(
              "m-auto rounded-md border border-white/10 shadow-2xl",
              zoomed
                ? "max-h-none max-w-none cursor-zoom-out"
                : "max-h-full max-w-full cursor-zoom-in object-contain",
            )}
          />
        ) : loaded.status === "loading" ? (
          <Spinner className="m-auto size-5 text-zinc-400" />
        ) : (
          <p className="m-auto flex items-center gap-2 text-sm text-zinc-400">
            <ImageOff className="size-4 shrink-0" aria-hidden />
            Image unavailable
          </p>
        )}
      </div>
    </>
  )
}
