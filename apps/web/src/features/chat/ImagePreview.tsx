import { ImageOff } from "lucide-react"
import type { GalleryImage } from "./imageGallery.ts"
import { useImageSrc } from "./imageSource.ts"

export function ImagePreview({ image }: { readonly image: GalleryImage }) {
  const loaded = useImageSrc(image)
  return (
    <>
      <div className="flex h-44 items-center justify-center overflow-hidden rounded-md bg-muted/40">
        {loaded.status === "ready" ? (
          <img src={loaded.src} alt="" className="max-h-full max-w-full object-contain" />
        ) : loaded.status === "loading" ? (
          <span className="size-full animate-pulse bg-muted/50" />
        ) : (
          <ImageOff aria-label="Image unavailable" className="size-4 text-muted-foreground" />
        )}
      </div>
      <p className="font-mono wrap-anywhere">{image.subtitle ?? image.downloadName}</p>
    </>
  )
}
