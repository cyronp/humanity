import { useAtomValue } from "@effect/atom-react"
import { SessionId } from "@humanity/contracts"
import { Atom, AsyncResult } from "effect/reactivity"
import { THREAD_IDLE_TTL } from "@/features/session/atoms"
import { HumanityClient } from "@/lib/rpc"
import type { GalleryImage } from "./imageGallery.ts"
import { excerptAtom } from "./richAtoms.ts"

export type LoadedImage =
  | { readonly status: "ready"; readonly src: string }
  | { readonly status: "loading" }
  | { readonly status: "error" }

const LOADING: LoadedImage = { status: "loading" }
const FAILED: LoadedImage = { status: "error" }

export const screenshotAtom = Atom.family((key: string) => {
  const slash = key.indexOf("/")
  return HumanityClient.query("Preview.screenshot", {
    sessionId: SessionId.make(key.slice(0, slash)),
    name: key.slice(slash + 1),
  }).pipe(Atom.setIdleTTL(THREAD_IDLE_TTL))
})

const screenshotSrcAtom = Atom.family((key: string) =>
  Atom.make((get): LoadedImage => {
    const result = get(screenshotAtom(key))
    if (AsyncResult.isSuccess(result))
      return { status: "ready", src: `data:image/png;base64,${result.value}` }
    return AsyncResult.isFailure(result) ? FAILED : LOADING
  }),
)

const workspaceSrcAtom = Atom.family((key: string) =>
  Atom.make((get): LoadedImage => {
    const result = get(excerptAtom(key))
    if (!AsyncResult.isSuccess(result)) return AsyncResult.isFailure(result) ? FAILED : LOADING
    const file = result.value
    if (file._tag === "Image")
      return { status: "ready", src: `data:${file.mimeType};base64,${file.base64}` }
    if (file._tag === "Text" && key.toLowerCase().endsWith(".svg"))
      return {
        status: "ready",
        src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(file.content)}`,
      }
    return FAILED
  }),
)

const noImageAtom = Atom.make(LOADING)

const srcAtomOf = ({ sessionId, source }: GalleryImage) => {
  switch (source._tag) {
    case "data":
      return noImageAtom
    case "screenshot":
      return screenshotSrcAtom(`${sessionId}/${source.name}`)
    case "workspace":
      return workspaceSrcAtom(`${sessionId}/${source.path}`)
  }
}

export const useImageSrc = (image: GalleryImage): LoadedImage => {
  const loaded = useAtomValue(srcAtomOf(image))
  return image.source._tag === "data" ? { status: "ready", src: image.source.src } : loaded
}
