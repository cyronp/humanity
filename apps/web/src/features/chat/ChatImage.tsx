import { useAtomValue } from "@effect/atom-react"
import { SessionId } from "@humanity/contracts"
import { cn } from "cn"
import { Atom, AsyncResult } from "effect/reactivity"
import { Check, Copy, Download, FileCode2, ImageOff, Maximize2 } from "lucide-react"
import {
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { IconButton } from "@/components/IconButton"
import { requestOpenFile } from "@/features/files/openRequest"
import { THREAD_IDLE_TTL } from "@/features/session/atoms"
import { HumanityClient } from "@/lib/rpc"
import type { LocalImageSource } from "./chatLinks.ts"
import {
  canCopyImageToClipboard,
  collectGalleryImages,
  copyImageToClipboard,
  downloadImage,
  type LightboxImageItem,
  registerGalleryImage,
  useOpenImageLightbox,
} from "./ImageLightbox.tsx"

export const screenshotAtom = Atom.family((key: string) => {
  const slash = key.indexOf("/")
  const sessionId = slash === -1 ? key : key.slice(0, slash)
  const name = slash === -1 ? "" : key.slice(slash + 1)
  return HumanityClient.query("Preview.screenshot", {
    sessionId: SessionId.make(sessionId),
    name,
  }).pipe(Atom.setIdleTTL(THREAD_IDLE_TTL))
})

export const workspaceImageAtom = Atom.family((key: string) => {
  const slash = key.indexOf("/")
  const sessionId = slash === -1 ? key : key.slice(0, slash)
  const path = slash === -1 ? "" : key.slice(slash + 1)
  return HumanityClient.query("Files.read", {
    sessionId: SessionId.make(sessionId),
    path,
  }).pipe(Atom.setIdleTTL(THREAD_IDLE_TTL))
})

export type ChatImageSize = "markdown" | "strip" | "tool"

const SIZE_CLASSES: Record<
  ChatImageSize,
  { readonly frame: string; readonly img: string; readonly loading: string }
> = {
  markdown: {
    frame: "max-w-[min(100%,22rem)]",
    img: "max-h-44 max-w-full",
    loading: "aspect-video h-40 w-64 max-w-full",
  },
  strip: {
    frame: "max-w-[min(100%,18rem)]",
    img: "max-h-40 max-w-full",
    loading: "h-40 w-56 max-w-full",
  },
  tool: {
    frame: "max-w-[min(100%,24rem)]",
    img: "max-h-56 max-w-full",
    loading: "h-40 w-64 max-w-full",
  },
}

const basenameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1) || path

function useScreenshotSrc(sessionId: string, name: string) {
  const result = useAtomValue(screenshotAtom(`${sessionId}/${name}`))
  if (AsyncResult.isSuccess(result)) {
    return { status: "ready" as const, src: `data:image/png;base64,${result.value}` }
  }
  return AsyncResult.isFailure(result)
    ? { status: "error" as const }
    : { status: "loading" as const }
}

function useWorkspaceImageSrc(sessionId: string, path: string) {
  const result = useAtomValue(workspaceImageAtom(`${sessionId}/${path}`))
  if (AsyncResult.isSuccess(result)) {
    const file = result.value
    if (file._tag === "Image") {
      return { status: "ready" as const, src: `data:${file.mimeType};base64,${file.base64}` }
    }
    if (file._tag === "Text" && path.toLowerCase().endsWith(".svg")) {
      return {
        status: "ready" as const,
        src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(file.content)}`,
      }
    }
    return { status: "error" as const }
  }
  return AsyncResult.isFailure(result)
    ? { status: "error" as const }
    : { status: "loading" as const }
}

function ImageUnavailable({ label }: { readonly label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
      <ImageOff className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">Image unavailable{label ? ` · ${label}` : ""}</span>
    </span>
  )
}

function ImageLoading({ label, size }: { readonly label: string; readonly size: ChatImageSize }) {
  return (
    <span
      role="status"
      aria-label={`Loading ${label}`}
      className={cn(
        "block shrink-0 animate-pulse rounded-lg border border-border/50 bg-muted/50",
        SIZE_CLASSES[size].loading,
      )}
    />
  )
}

function ScreenshotChatImage({
  sessionId,
  name,
  alt,
  subtitle,
  size,
  insideLink,
}: {
  readonly sessionId: string
  readonly name: string
  readonly alt: string
  readonly subtitle?: string | undefined
  readonly size: ChatImageSize
  readonly insideLink: boolean
}) {
  const loaded = useScreenshotSrc(sessionId, name)
  const label = alt.trim() || name
  if (loaded.status === "loading") return <ImageLoading label={label} size={size} />
  if (loaded.status === "error") return <ImageUnavailable label={label} />
  return (
    <ChatImageCard
      src={loaded.src}
      alt={label}
      subtitle={subtitle}
      downloadName={name}
      sessionId={sessionId}
      size={size}
      insideLink={insideLink}
    />
  )
}

function WorkspaceChatImage({
  sessionId,
  path,
  alt,
  subtitle,
  size,
  insideLink,
}: {
  readonly sessionId: string
  readonly path: string
  readonly alt: string
  readonly subtitle?: string | undefined
  readonly size: ChatImageSize
  readonly insideLink: boolean
}) {
  const loaded = useWorkspaceImageSrc(sessionId, path)
  const fallbackName = basenameOf(path)
  const label = alt.trim() || fallbackName
  if (loaded.status === "loading") return <ImageLoading label={label} size={size} />
  if (loaded.status === "error") return <ImageUnavailable label={label} />
  return (
    <ChatImageCard
      src={loaded.src}
      alt={label}
      subtitle={subtitle ?? path}
      downloadName={fallbackName}
      sessionId={sessionId}
      workspacePath={path}
      size={size}
      insideLink={insideLink}
    />
  )
}

export function LocalChatImage({
  sessionId,
  source,
  alt,
  subtitle,
  size = "markdown",
  insideLink = false,
}: {
  readonly sessionId: string
  readonly source: LocalImageSource
  readonly alt: string
  readonly subtitle?: string | undefined
  readonly size?: ChatImageSize
  readonly insideLink?: boolean
}) {
  return source._tag === "screenshot" ? (
    <ScreenshotChatImage
      sessionId={sessionId}
      name={source.name}
      alt={alt}
      subtitle={subtitle}
      size={size}
      insideLink={insideLink}
    />
  ) : (
    <WorkspaceChatImage
      sessionId={sessionId}
      path={source.path}
      alt={alt}
      subtitle={subtitle}
      size={size}
      insideLink={insideLink}
    />
  )
}

export function ChatImageCard({
  src,
  alt,
  subtitle,
  downloadName,
  sessionId,
  workspacePath,
  size = "markdown",
  insideLink = false,
}: {
  readonly src: string
  readonly alt: string
  readonly subtitle?: string | undefined
  readonly downloadName: string
  readonly sessionId?: string | undefined
  readonly workspacePath?: string | undefined
  readonly size?: ChatImageSize
  readonly insideLink?: boolean
}) {
  const openLightbox = useOpenImageLightbox()
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState(false)

  const item = useMemo<LightboxImageItem>(
    () => ({
      src,
      alt,
      subtitle,
      downloadName,
      sessionId,
      workspacePath,
    }),
    [alt, downloadName, sessionId, src, subtitle, workspacePath],
  )

  useEffect(() => {
    const el = imgRef.current
    if (el === null) return
    registerGalleryImage(el, item)
    return () => registerGalleryImage(el, null)
  }, [item])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1800)
    return () => window.clearTimeout(timer)
  }, [copied])

  const expand = useCallback(
    (event?: MouseEvent | KeyboardEvent) => {
      if (insideLink || openLightbox === null) return
      event?.preventDefault()
      event?.stopPropagation()
      openLightbox(collectGalleryImages(imgRef.current, item))
    },
    [insideLink, openLightbox, item],
  )

  if (failed) return <ImageUnavailable label={alt} />

  const canOpenFile = workspacePath !== undefined && sessionId !== undefined
  const canCopy = canCopyImageToClipboard()

  return (
    <span
      className={cn(
        "group/chat-image relative my-1 inline-block overflow-hidden rounded-lg border border-border/50 align-top after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-inset after:ring-black/10 dark:after:ring-white/12",
        SIZE_CLASSES[size].frame,
      )}
    >
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        onClick={expand}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") expand(event)
        }}
        role={insideLink || openLightbox === null ? undefined : "button"}
        tabIndex={insideLink || openLightbox === null ? undefined : 0}
        aria-label={insideLink || openLightbox === null ? undefined : `Expand ${alt}`}
        className={cn(
          "block h-auto w-auto object-contain",
          SIZE_CLASSES[size].img,
          !insideLink && openLightbox !== null && "cursor-zoom-in",
        )}
      />
      {!insideLink && (
        <span className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-end p-2 opacity-0 transition-opacity group-focus-within/chat-image:opacity-100 group-hover/chat-image:opacity-100">
          <span className="pointer-events-auto flex items-center gap-0.5 rounded-lg border border-white/12 bg-zinc-950/75 p-0.5 text-zinc-100 shadow-md backdrop-blur-md">
            {canOpenFile && (
              <IconButton
                variant="ghost"
                size="icon-xs"
                className="text-zinc-200 hover:bg-white/15 hover:text-white"
                label="Open in Files"
                onClick={(event) => {
                  event.stopPropagation()
                  requestOpenFile(sessionId, workspacePath)
                }}
              >
                <FileCode2 className="size-3.5" />
              </IconButton>
            )}
            {canCopy && (
              <IconButton
                variant="ghost"
                size="icon-xs"
                className="text-zinc-200 hover:bg-white/15 hover:text-white"
                label={copied ? "Copied" : "Copy image"}
                onClick={(event) => {
                  event.stopPropagation()
                  void copyImageToClipboard(src).then(setCopied)
                }}
              >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              </IconButton>
            )}
            <IconButton
              variant="ghost"
              size="icon-xs"
              className="text-zinc-200 hover:bg-white/15 hover:text-white"
              label="Save image"
              onClick={(event) => {
                event.stopPropagation()
                downloadImage(src, downloadName)
              }}
            >
              <Download className="size-3.5" />
            </IconButton>
            {openLightbox !== null && (
              <IconButton
                variant="ghost"
                size="icon-xs"
                className="text-zinc-200 hover:bg-white/15 hover:text-white"
                label="Expand image"
                onClick={expand}
              >
                <Maximize2 className="size-3.5" />
              </IconButton>
            )}
          </span>
        </span>
      )}
    </span>
  )
}
