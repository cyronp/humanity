import { useAtomValue } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { type ReactNode, useMemo } from "react"
import { fileListAtom } from "@/features/files/atoms"
import { requestOpenFile } from "@/features/files/openRequest"
import {
  type FileIndex,
  indexFiles,
  isDisplayableImagePath,
  resolveFile,
  resolveWorkspacePath,
} from "./chatLinks.ts"
import { FileCard } from "./FileCard.tsx"
import { FileTypeIcon } from "./FileTypeIcon.tsx"
import { FILE_CHIP, InlineAction, textOf } from "./InlineAction.tsx"
import { useGalleryImage } from "./ImageLightbox.tsx"
import { localImage } from "./imageGallery.ts"
import { LinkHover } from "./LinkHover.tsx"

const indexes = new WeakMap<ReadonlyArray<string>, FileIndex>()

const indexOf = (files: ReadonlyArray<string>): FileIndex => {
  const known = indexes.get(files)
  if (known !== undefined) return known
  const index = indexFiles(files)
  indexes.set(files, index)
  return index
}

export const useFileIndex = (session: Session): FileIndex | undefined => {
  const listing = useAtomValue(fileListAtom(session.id))
  return AsyncResult.isSuccess(listing) ? indexOf(listing.value.files) : undefined
}

export const useResolvedFile = (session: Session, path: string): string | undefined => {
  const index = useFileIndex(session)
  return useMemo(
    () => (index === undefined ? undefined : resolveFile(path, index, session.worktreePath)),
    [index, path, session.worktreePath],
  )
}

export const useOpenFile = (
  sessionId: string,
  path: string | undefined,
  line: number | null,
  name?: string,
) => {
  const image = useMemo(
    () =>
      path === undefined || line !== null || !isDisplayableImagePath(path)
        ? undefined
        : localImage(sessionId, { _tag: "workspace", path, displayPath: path }, name),
    [line, name, path, sessionId],
  )
  const { ref, open } = useGalleryImage(image)
  return {
    ref,
    inFiles: open === undefined,
    open:
      open ??
      (() => {
        if (path !== undefined) requestOpenFile(sessionId, path, line)
      }),
  }
}

export function FileReference({
  session,
  path,
  line,
  linkText,
  allowUnlisted = false,
  children,
}: {
  readonly session: Session
  readonly path: string
  readonly line: number | null
  readonly linkText?: ReactNode
  readonly allowUnlisted?: boolean
  readonly children: ReactNode
}) {
  const index = useFileIndex(session)
  const resolved = useMemo(() => {
    if (allowUnlisted) return resolveWorkspacePath(path, session.worktreePath, index)
    return index === undefined ? undefined : resolveFile(path, index, session.worktreePath)
  }, [allowUnlisted, index, path, session.worktreePath])
  const { ref, open } = useOpenFile(session.id, resolved, line, textOf(linkText))
  if (resolved === undefined) return children
  return (
    <LinkHover card={<FileCard sessionId={session.id} path={resolved} line={line} />}>
      <InlineAction
        ref={ref}
        onPress={open}
        className={cn(
          FILE_CHIP,
          "wrap-anywhere",
          linkText === undefined && "font-mono text-[0.86em]",
        )}
      >
        <FileTypeIcon path={resolved} tight className="size-[0.95em] shrink-0" />
        <span>{linkText ?? textOf(children)}</span>
      </InlineAction>
    </LinkHover>
  )
}
