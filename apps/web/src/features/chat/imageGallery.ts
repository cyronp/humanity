import type { LocalImageSource } from "./chatLinks.ts"

export type ImageSource = { readonly _tag: "data"; readonly src: string } | LocalImageSource

export interface GalleryImage {
  readonly source: ImageSource
  readonly alt: string
  readonly subtitle?: string | undefined
  readonly downloadName: string
  readonly sessionId: string
}

export interface PlacedImage {
  readonly image: GalleryImage
  readonly group: unknown
}

export interface Gallery {
  readonly images: ReadonlyArray<GalleryImage>
  readonly index: number
}

export const localImage = (
  sessionId: string,
  source: LocalImageSource,
  alt = "",
  subtitle?: string,
): GalleryImage => {
  const file = source._tag === "screenshot" ? source.name : source.path
  const downloadName = file.slice(file.lastIndexOf("/") + 1)
  return {
    source,
    alt: alt.trim() || downloadName,
    subtitle: subtitle ?? (source._tag === "workspace" ? source.path : undefined),
    downloadName,
    sessionId,
  }
}

export const imageKey = ({ sessionId, source }: GalleryImage): string => {
  switch (source._tag) {
    case "data":
      return source.src
    case "screenshot":
      return `${sessionId}/shot:${source.name}`
    case "workspace":
      return `${sessionId}/file:${source.path}`
  }
}

export const galleryAround = (
  placed: ReadonlyArray<PlacedImage>,
  selected: PlacedImage,
): Gallery => {
  const shown = new Map<string, PlacedImage>()
  for (const each of placed) {
    const key = imageKey(each.image)
    const known = shown.get(key)
    if (
      known === undefined ||
      each === selected ||
      (known !== selected && known.group !== selected.group && each.group === selected.group)
    ) {
      shown.set(key, each)
    }
  }
  const kept = new Set(shown.values())
  const images = placed.filter((each) => kept.has(each))
  const index = images.indexOf(selected)
  return index === -1
    ? { images: [selected.image], index: 0 }
    : { images: images.map((each) => each.image), index }
}
