import { cn } from "cn"
import { Download, FileCode2, ImageOff, Maximize2 } from "lucide-react"
import { type KeyboardEvent, type MouseEvent, useMemo, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { requestOpenFile } from "@/features/files/openRequest"
import type { LocalImageSource } from "./chatLinks.ts"
import { CopyImageButton, downloadImage, useGalleryImage } from "./ImageLightbox.tsx"
import { type GalleryImage, localImage } from "./imageGallery.ts"
import { useImageSrc } from "./imageSource.ts"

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

function ImageUnavailable({ label }: { readonly label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
      <ImageOff className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">Image unavailable{label ? ` · ${label}` : ""}</span>
    </span>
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
  const image = useMemo(
    () => localImage(sessionId, source, alt, subtitle),
    [alt, sessionId, source, subtitle],
  )
  return <ChatImageCard image={image} size={size} insideLink={insideLink} />
}

export function ChatImageCard({
  image,
  size = "markdown",
  insideLink = false,
}: {
  readonly image: GalleryImage
  readonly size?: ChatImageSize
  readonly insideLink?: boolean
}) {
  const { alt, downloadName, sessionId } = image
  const loaded = useImageSrc(image)
  const { ref, open } = useGalleryImage(insideLink ? undefined : image)
  const [failed, setFailed] = useState(false)

  if (failed || loaded.status === "error") return <ImageUnavailable label={alt} />
  if (loaded.status === "loading")
    return (
      <span
        ref={ref}
        role="status"
        aria-label={`Loading ${alt}`}
        className={cn(
          "block shrink-0 animate-pulse rounded-lg border border-border/50 bg-muted/50",
          SIZE_CLASSES[size].loading,
        )}
      />
    )

  const { src } = loaded
  const workspacePath = image.source._tag === "workspace" ? image.source.path : undefined
  const expand = (event: MouseEvent | KeyboardEvent) => {
    if (open === undefined) return
    event.preventDefault()
    event.stopPropagation()
    open()
  }

  return (
    <span
      className={cn(
        "group/chat-image relative my-1 inline-block overflow-hidden rounded-lg border border-border/50 align-top after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-inset after:ring-black/10 dark:after:ring-white/12",
        SIZE_CLASSES[size].frame,
      )}
    >
      <img
        ref={ref}
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        onClick={expand}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") expand(event)
        }}
        role={open === undefined ? undefined : "button"}
        tabIndex={open === undefined ? undefined : 0}
        aria-label={open === undefined ? undefined : `Expand ${alt}`}
        className={cn(
          "block h-auto w-auto object-contain",
          SIZE_CLASSES[size].img,
          open !== undefined && "cursor-zoom-in",
        )}
      />
      {!insideLink && (
        <span className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-end p-2 opacity-0 transition-opacity group-focus-within/chat-image:opacity-100 group-hover/chat-image:opacity-100">
          <span className="pointer-events-auto flex items-center gap-0.5 rounded-lg border border-white/12 bg-zinc-950/75 p-0.5 text-zinc-100 shadow-md backdrop-blur-md">
            {workspacePath !== undefined && (
              <IconButton
                variant="ghost"
                size="icon-xs"
                className="text-zinc-200 hover:bg-white/15 hover:text-white"
                label="Open in Files"
                onClick={() => requestOpenFile(sessionId, workspacePath)}
              >
                <FileCode2 className="size-3.5" />
              </IconButton>
            )}
            <CopyImageButton
              src={src}
              size="icon-xs"
              className="text-zinc-200 hover:bg-white/15 hover:text-white"
            />
            <IconButton
              variant="ghost"
              size="icon-xs"
              className="text-zinc-200 hover:bg-white/15 hover:text-white"
              label="Save image"
              onClick={() => downloadImage(src, downloadName)}
            >
              <Download className="size-3.5" />
            </IconButton>
            {open !== undefined && (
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
