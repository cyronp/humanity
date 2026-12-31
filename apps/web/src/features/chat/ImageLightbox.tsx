import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react"
import { IconButton } from "@/components/IconButton"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { requestOpenFile } from "@/features/files/openRequest"
import { cn } from "cn"

export interface LightboxImageItem {
  readonly src: string
  readonly alt: string
  readonly subtitle?: string | undefined
  readonly downloadName: string
  readonly sessionId?: string | undefined
  readonly workspacePath?: string | undefined
}

export interface LightboxState {
  readonly images: ReadonlyArray<LightboxImageItem>
  readonly index: number
}

const galleryItems = new WeakMap<Element, LightboxImageItem>()

export const registerGalleryImage = (
  element: Element | null,
  item: LightboxImageItem | null,
): void => {
  if (element === null) return
  if (item === null) galleryItems.delete(element)
  else galleryItems.set(element, item)
}

export const collectGalleryImages = (
  element: Element | null,
  selected: LightboxImageItem,
): LightboxState => {
  const scope =
    element?.closest("[data-chat-images]") ??
    element?.closest("[data-slot=message-scroller-content]") ??
    element?.closest("article")
  if (scope == null) return { images: [selected], index: 0 }
  const images: Array<LightboxImageItem> = []
  let index = -1
  for (const img of scope.querySelectorAll("img")) {
    const item = galleryItems.get(img)
    if (item === undefined) continue
    if (img === element) {
      index = images.length
      images.push(selected)
    } else {
      images.push(item)
    }
  }
  return index < 0 ? { images: [selected], index: 0 } : { images, index }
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

type OpenLightbox = (state: LightboxState) => void

const LightboxContext = createContext<OpenLightbox | null>(null)

export const useOpenImageLightbox = (): OpenLightbox | null => useContext(LightboxContext)

export function ImageLightboxProvider({ children }: { readonly children: ReactNode }) {
  const [state, setState] = useState<LightboxState | null>(null)
  const open = useCallback((next: LightboxState) => setState(next), [])
  const close = useCallback(() => setState(null), [])
  return (
    <LightboxContext.Provider value={open}>
      {children}
      {state !== null && <ImageLightboxDialog state={state} onClose={close} />}
    </LightboxContext.Provider>
  )
}

function ImageLightboxDialog({
  state,
  onClose,
}: {
  readonly state: LightboxState
  readonly onClose: () => void
}) {
  const [index, setIndex] = useState(state.index)
  const [zoomed, setZoomed] = useState(false)
  const [copied, setCopied] = useState(false)
  const [dimensions, setDimensions] = useState<{ readonly w: number; readonly h: number } | null>(
    null,
  )

  const count = state.images.length
  const safeIndex = count > 0 ? ((index % count) + count) % count : 0
  const item = state.images[safeIndex]

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1800)
    return () => window.clearTimeout(timer)
  }, [copied])

  if (item === undefined) return null

  const step = (delta: -1 | 1) => {
    if (count <= 1) return
    setZoomed(false)
    setDimensions(null)
    setIndex((current) => current + delta)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (count <= 1) return
    if (event.key === "ArrowLeft") {
      event.preventDefault()
      step(-1)
    } else if (event.key === "ArrowRight") {
      event.preventDefault()
      step(1)
    }
  }

  const title = item.alt || item.downloadName
  const meta = [
    item.subtitle && item.subtitle !== title ? item.subtitle : undefined,
    dimensions !== null ? `${dimensions.w}×${dimensions.h}` : undefined,
    count > 1 ? `${safeIndex + 1} / ${count}` : undefined,
  ]
    .filter((part): part is string => part !== undefined)
    .join(" · ")

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent
        showCloseButton={false}
        overlayClassName="bg-black/80 backdrop-blur-sm"
        onKeyDown={onKeyDown}
        className="flex h-[90vh] max-h-[90vh] w-[92vw] max-w-[92vw] flex-col gap-0 overflow-hidden border-white/10 bg-zinc-950/95 p-0 text-zinc-100 shadow-2xl sm:max-w-[92vw]"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <div className="flex shrink-0 items-center gap-2 border-b border-white/10 px-4 py-2.5">
          <div className="flex min-w-0 flex-1 items-baseline gap-2">
            <span className="truncate text-sm font-medium text-zinc-100">{title}</span>
            {meta !== "" && (
              <span className="shrink-0 truncate font-mono text-xs text-zinc-400">{meta}</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {item.workspacePath !== undefined && item.sessionId !== undefined && (
              <IconButton
                variant="ghost"
                size="icon-sm"
                className="text-zinc-300 hover:bg-white/10 hover:text-white"
                label="Open in Files"
                onClick={() => {
                  requestOpenFile(item.sessionId!, item.workspacePath!)
                  onClose()
                }}
              >
                <FileCode2 className="size-4" />
              </IconButton>
            )}
            {canCopyImageToClipboard() && (
              <IconButton
                variant="ghost"
                size="icon-sm"
                className="text-zinc-300 hover:bg-white/10 hover:text-white"
                label={copied ? "Copied" : "Copy image"}
                onClick={() => void copyImageToClipboard(item.src).then(setCopied)}
              >
                {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              </IconButton>
            )}
            <IconButton
              variant="ghost"
              size="icon-sm"
              className="text-zinc-300 hover:bg-white/10 hover:text-white"
              label="Save image"
              onClick={() => downloadImage(item.src, item.downloadName)}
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

        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
          {count > 1 && (
            <IconButton
              variant="ghost"
              size="icon"
              label="Previous image"
              onClick={() => step(-1)}
              className="fixed left-6 top-1/2 z-10 -translate-y-1/2 rounded-full border border-white/10 bg-zinc-900/80 text-zinc-100 backdrop-blur-sm hover:bg-zinc-800 hover:text-white"
            >
              <ChevronLeft className="size-5" />
            </IconButton>
          )}
          <img
            src={item.src}
            alt={title}
            onLoad={(event) => {
              const img = event.currentTarget
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                setDimensions({ w: img.naturalWidth, h: img.naturalHeight })
              }
            }}
            onClick={() => setZoomed((current) => !current)}
            className={cn(
              "rounded-md border border-white/10 shadow-2xl transition-transform",
              zoomed
                ? "max-h-none max-w-none cursor-zoom-out"
                : "max-h-full max-w-full cursor-zoom-in object-contain",
            )}
          />
          {count > 1 && (
            <IconButton
              variant="ghost"
              size="icon"
              label="Next image"
              onClick={() => step(1)}
              className="fixed right-6 top-1/2 z-10 -translate-y-1/2 rounded-full border border-white/10 bg-zinc-900/80 text-zinc-100 backdrop-blur-sm hover:bg-zinc-800 hover:text-white"
            >
              <ChevronRight className="size-5" />
            </IconButton>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
