import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  type Attachment,
  type AttachmentContent,
  type AttachmentKind,
  type AttachmentUpload,
  checkAttachment,
  checkAttachmentSet,
  formatBytes,
  type SessionId,
} from "@humanity/contracts"
import { cn } from "cn"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { FileText, ImageOff, X } from "lucide-react"
import {
  type ClipboardEvent,
  type DragEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { Hint } from "@/components/Hint"
import { InlineError } from "@/components/InlineError"
import {
  AttachmentAction,
  AttachmentActions,
  Attachment as AttachmentCard,
  AttachmentContent as AttachmentCardContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from "@/components/ui/attachment"
import { InputGroupAddon } from "@/components/ui/input-group"
import { Skeleton } from "@/components/ui/skeleton"
import { attachmentAtom, fetchAttachmentAtom } from "@/features/session/atoms"
import type { StoredAttachment } from "@/features/session/drafts"
import { describeCause } from "@/lib/errors"
import { AttachmentStrip } from "./AttachmentStrip.tsx"
import { CHIP, CHIP_MEDIA, CHIP_TEXT } from "./BlockChip.tsx"
import { useGalleryImage } from "./ImageLightbox.tsx"
import type { GalleryImage } from "./imageGallery.ts"
import { Reorder } from "@/components/motion/Reorder"
import { fadeIn } from "@/lib/motion"

interface DraftAttachment {
  readonly id: string
  readonly name: string
  readonly size: number
  readonly kind: AttachmentKind
  readonly data: string
  readonly previewUrl: string | undefined
}

const toBase64 = (bytes: Uint8Array): string => {
  let binary = ""
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000))
  }
  return btoa(binary)
}

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files")

const restore = (stored: ReadonlyArray<StoredAttachment>) =>
  stored.map((item): DraftAttachment => {
    if (item.kind !== "image") return { ...item, previewUrl: undefined }
    const check = checkAttachment(
      Uint8Array.from(atob(item.data.slice(0, 64)), (c) => c.charCodeAt(0)),
    )
    const mediaType = check.ok ? check.mediaType : "image/png"
    return { ...item, previewUrl: `data:${mediaType};base64,${item.data}` }
  })

export const storedAttachments = (
  items: ReadonlyArray<DraftAttachment>,
): ReadonlyArray<StoredAttachment> =>
  items.map(({ id, name, size, kind, data }) => ({ id, name, size, kind, data }))

export function useAttachmentDraft(initial: ReadonlyArray<StoredAttachment> = []) {
  const previews = useRef(new Set<string>())
  const [items, setItems] = useState<ReadonlyArray<DraftAttachment>>(() => restore(initial))
  const [error, setError] = useState<string>()
  const [reading, setReading] = useState(0)
  const [dragging, setDragging] = useState(false)
  const latest = useRef(items)
  useEffect(() => {
    latest.current = items
  }, [items])

  useEffect(() => {
    const urls = previews.current
    return () => {
      for (const url of urls) URL.revokeObjectURL(url)
      urls.clear()
    }
  }, [])

  const release = (item: DraftAttachment) => {
    if (item.previewUrl === undefined) return
    URL.revokeObjectURL(item.previewUrl)
    previews.current.delete(item.previewUrl)
  }

  const add = async (files: ReadonlyArray<File>) => {
    if (files.length === 0) return
    setError(undefined)
    setReading((count) => count + 1)
    const problems: Array<string> = []
    const added: Array<DraftAttachment> = []
    for (const file of files) {
      const name = file.name || "pasted file"
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const check = checkAttachment(bytes)
        if (!check.ok) {
          problems.push(`${name}: ${check.reason}`)
          continue
        }
        let previewUrl: string | undefined
        if (check.kind === "image") {
          previewUrl = URL.createObjectURL(file)
          previews.current.add(previewUrl)
        }
        added.push({
          id: crypto.randomUUID(),
          name,
          size: bytes.length,
          kind: check.kind,
          data: toBase64(bytes),
          previewUrl,
        })
      } catch {
        problems.push(`${name}: The file could not be read.`)
      }
    }
    setReading((count) => count - 1)
    const tooMany = checkAttachmentSet([...latest.current, ...added].map((item) => item.size))
    if (tooMany === undefined) {
      setItems((current) => [...current, ...added])
    } else {
      problems.push(tooMany)
      added.forEach(release)
    }
    if (problems.length > 0) setError(problems.join("\n"))
  }

  const remove = (id: string) => {
    const item = items.find((candidate) => candidate.id === id)
    if (item !== undefined) release(item)
    setItems((current) => current.filter((candidate) => candidate.id !== id))
  }

  const clear = () => {
    items.forEach(release)
    setItems([])
    setError(undefined)
  }

  const onPaste = (event: ClipboardEvent) => {
    const files = Array.from(event.clipboardData.files)
    if (files.length === 0 || event.clipboardData.types.includes("text/plain")) return
    event.preventDefault()
    void add(files)
  }

  const dropProps = {
    "data-dragging": dragging || undefined,
    onDragOver: (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = "copy"
      setDragging(true)
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
    },
    onDrop: (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      setDragging(false)
      void add(Array.from(event.dataTransfer.files))
    },
  }

  const uploads: ReadonlyArray<AttachmentUpload> = items.map(({ name, data }) => ({ name, data }))

  return {
    items,
    uploads,
    error,
    dismissError: () => setError(undefined),
    reading: reading > 0,
    dragging,
    add,
    remove,
    restore: (saved: ReadonlyArray<StoredAttachment>) => {
      clear()
      setItems(restore(saved))
    },
    clear,
    onPaste,
    dropProps,
  }
}

export type AttachmentDraft = ReturnType<typeof useAttachmentDraft>

export const dropTargetClass =
  "transition-[border-color,box-shadow] duration-150 ease-out data-[dragging]:border-info data-[dragging]:ring-3 data-[dragging]:ring-info/25"

export function AttachmentTray({
  draft,
  blocks,
}: {
  readonly draft: AttachmentDraft
  readonly blocks: ReadonlyArray<ReactNode>
}) {
  const tray = useRef<HTMLDivElement>(null)
  if (draft.items.length === 0 && blocks.length === 0 && !draft.reading) return null
  return (
    <InputGroupAddon ref={tray} align="block-start" className="relative px-0 pt-[7px] pb-0.5">
      <Reorder order={draft.items.map((item) => item.id).join(" ")} list={tray}>
        <AttachmentStrip>
          {draft.items.map((item) => (
            <AttachmentCard
              key={item.id}
              data-motion-key={item.id}
              size="xs"
              className={cn(CHIP, "animate-in duration-150 ease-out fade-in-0 zoom-in-90")}
            >
              {item.previewUrl === undefined ? (
                <AttachmentMedia className={CHIP_MEDIA}>
                  <FileText className="size-4 text-muted-foreground" />
                </AttachmentMedia>
              ) : (
                <AttachmentMedia variant="image" className={CHIP_MEDIA}>
                  <img src={item.previewUrl} alt="" />
                </AttachmentMedia>
              )}
              <AttachmentCardContent className={CHIP_TEXT}>
                <AttachmentTitle>{item.name}</AttachmentTitle>
                <AttachmentDescription className="mt-0">
                  {formatBytes(item.size)}
                </AttachmentDescription>
              </AttachmentCardContent>
              <AttachmentActions>
                <Hint label="Remove">
                  <AttachmentAction
                    variant="muted"
                    aria-label={`Remove ${item.name}`}
                    onClick={() => draft.remove(item.id)}
                  >
                    <X className="size-4" />
                  </AttachmentAction>
                </Hint>
              </AttachmentActions>
            </AttachmentCard>
          ))}
          {blocks}
          {draft.reading && (
            <Skeleton className="h-12 w-32 shrink-0 rounded-lg" aria-label="Reading files" />
          )}
        </AttachmentStrip>
      </Reorder>
    </InputGroupAddon>
  )
}

const blobOf = (content: AttachmentContent) => {
  const binary = atob(content.data)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  const type = content.mediaType === "text/plain" ? "text/plain;charset=utf-8" : content.mediaType
  return new Blob([bytes], { type })
}

const useOpenAttachment = (sessionId: SessionId) => {
  const load = useAtomSet(fetchAttachmentAtom, { mode: "promiseExit" })
  const [error, setError] = useState<string>()
  const open = useCallback(
    async (attachment: Attachment) => {
      setError(undefined)
      const tab = window.open("", "_blank")
      const exit = await load({ payload: { sessionId, attachmentId: attachment.id } })
      if (Exit.isFailure(exit)) {
        tab?.close()
        setError(describeCause(exit.cause))
        return
      }
      const url = URL.createObjectURL(blobOf(exit.value))
      if (tab === null) window.location.assign(url)
      else tab.location.href = url
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    },
    [load, sessionId],
  )
  return { open, error }
}

export function MessageAttachments({
  sessionId,
  attachments,
}: {
  readonly sessionId: SessionId
  readonly attachments: ReadonlyArray<Attachment>
}) {
  const { open, error } = useOpenAttachment(sessionId)
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex max-w-[85%] flex-wrap justify-end gap-2">
        {attachments.map((attachment) =>
          attachment.kind === "image" ? (
            <ImageThumbnail
              key={attachment.id}
              sessionId={sessionId}
              attachment={attachment}
              onOpen={() => void open(attachment)}
            />
          ) : (
            <AttachmentCard
              key={attachment.id}
              size="xs"
              className={cn(
                CHIP,
                "has-data-[slot=attachment-content]:pr-3 has-[>a,>button]:hover:bg-muted",
              )}
            >
              <Hint label={`Open ${attachment.name}`}>
                <AttachmentTrigger
                  onClick={() => void open(attachment)}
                  aria-label={`Open ${attachment.name}`}
                />
              </Hint>
              <AttachmentMedia className={CHIP_MEDIA}>
                <FileText className="size-4 text-muted-foreground" />
              </AttachmentMedia>
              <AttachmentCardContent className={CHIP_TEXT}>
                <AttachmentTitle>{attachment.name}</AttachmentTitle>
                <AttachmentDescription className="mt-0">
                  {attachment.kind === "pdf" ? "PDF" : "Text"} · {formatBytes(attachment.size)}
                </AttachmentDescription>
              </AttachmentCardContent>
            </AttachmentCard>
          ),
        )}
      </div>
      {error !== undefined && <InlineError>{error}</InlineError>}
    </div>
  )
}

function ImageThumbnail({
  sessionId,
  attachment,
  onOpen,
}: {
  readonly sessionId: SessionId
  readonly attachment: Attachment
  readonly onOpen: () => void
}) {
  const result = useAtomValue(attachmentAtom(`${sessionId}/${attachment.id}`))
  const src = AsyncResult.isSuccess(result)
    ? `data:${result.value.mediaType};base64,${result.value.data}`
    : undefined
  const image = useMemo<GalleryImage | undefined>(
    () =>
      src === undefined
        ? undefined
        : {
            source: { _tag: "data", src },
            alt: attachment.name,
            downloadName: attachment.name,
            sessionId,
          },
    [attachment.name, sessionId, src],
  )
  const { ref, open } = useGalleryImage(image)
  const [waited] = useState(src === undefined)

  if (src !== undefined) {
    return (
      <Hint label={`Open ${attachment.name}`}>
        <button
          type="button"
          onClick={open ?? onOpen}
          className="relative cursor-zoom-in overflow-hidden rounded-lg border border-border/50 transition-opacity hover:opacity-95 after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-inset after:ring-black/10 dark:after:ring-white/12"
        >
          <img
            ref={ref}
            src={src}
            alt={attachment.name}
            onLoad={waited ? fadeIn : undefined}
            className="block max-h-48 max-w-64 object-contain"
          />
        </button>
      </Hint>
    )
  }
  if (AsyncResult.isFailure(result)) {
    return (
      <AttachmentCard
        size="xs"
        className="h-12 min-w-0 flex-nowrap gap-2 bg-background px-3 text-muted-foreground"
        title="This image is no longer stored."
      >
        <ImageOff className="size-4 shrink-0" />
        <AttachmentTitle className="font-normal">{attachment.name}</AttachmentTitle>
      </AttachmentCard>
    )
  }
  return <Skeleton className="size-24 rounded-lg" aria-label={`Loading ${attachment.name}`} />
}
