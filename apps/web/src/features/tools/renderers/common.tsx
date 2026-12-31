import type { Session } from "@humanity/contracts"
import { cn } from "cn"
import { isDisplayableImagePath, resolveWorkspacePath } from "@/features/chat/chatLinks"
import { useChatThread } from "@/features/chat/chatThread"
import { FileCard } from "@/features/chat/FileCard"
import { LinkHover } from "@/features/chat/LinkHover"
import { useOpenFile, useResolvedFile } from "@/features/chat/FileReference"
import { folderOf, nameOf } from "@/features/diff/FileDiffView"
import { type ReactNode, useMemo } from "react"
import { ScrollArea } from "@/components/ui/scroll-area"
import { CodeBlock } from "../CodeBlock.tsx"

export function Line({ verb, children }: { readonly verb: string; readonly children?: ReactNode }) {
  return (
    <span className="flex min-w-0 items-baseline gap-1.5">
      <span className="shrink-0">{verb}</span>
      {children !== undefined && <span className="contents text-foreground/75">{children}</span>}
    </span>
  )
}

export function Mono({ children }: { readonly children: string }) {
  return (
    <code className="truncate font-mono text-xs" title={children}>
      {children}
    </code>
  )
}

export function InBackground() {
  return <span className="shrink-0 text-muted-foreground">in the background</span>
}

const PATH = "flex min-w-0 font-mono text-xs"

export function PathParts({ path }: { readonly path: string }) {
  const folder = folderOf(path)
  return (
    <>
      {folder !== "" && <span className="shrink-999 truncate text-muted-foreground">{folder}</span>}
      <span className="truncate">{nameOf(path)}</span>
    </>
  )
}

export function Path({
  path,
  line,
}: {
  readonly path: string
  readonly line?: number | undefined
}) {
  const session = useChatThread()
  if (session === null || path === "") return <PlainPath path={path} />
  return <PathLink session={session} path={path} line={line} />
}

function PlainPath({ path }: { readonly path: string }) {
  return (
    <code className={PATH} title={path}>
      {path === "" ? "(no path)" : <PathParts path={path} />}
    </code>
  )
}

function PathLink({
  session,
  path,
  line,
}: {
  readonly session: Session
  readonly path: string
  readonly line: number | undefined
}) {
  const listed = useResolvedFile(session, path)
  const resolved =
    listed ??
    (isDisplayableImagePath(path) ? resolveWorkspacePath(path, session.worktreePath) : undefined)
  const { ref, inFiles, open: openFile } = useOpenFile(session.id, resolved, line ?? null)
  if (resolved === undefined) return <PlainPath path={path} />
  const open = (event: { stopPropagation: () => void; preventDefault: () => void }) => {
    event.stopPropagation()
    event.preventDefault()
    openFile()
  }
  const link = (
    <code
      ref={ref}
      role="link"
      tabIndex={0}
      title={
        inFiles ? `Open ${resolved}${line === undefined ? "" : `:${line}`} in Files` : undefined
      }
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === "Enter") open(event)
      }}
      className={cn(
        PATH,
        "cursor-pointer underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none",
      )}
    >
      <PathParts path={path} />
    </code>
  )
  return inFiles ? (
    link
  ) : (
    <LinkHover card={<FileCard sessionId={session.id} path={resolved} line={null} />}>
      {link}
    </LinkHover>
  )
}

export function DetailSection({
  label,
  children,
}: {
  readonly label: string
  readonly children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

export function OutputText({
  text,
  error = false,
}: {
  readonly text: string
  readonly error?: boolean
}) {
  return (
    <ScrollArea
      className={error ? "text-destructive" : "text-muted-foreground"}
      viewportClassName="max-h-80"
    >
      <pre className="py-1 font-mono leading-5 whitespace-pre-wrap break-all">
        {text === "" ? "(empty)" : text}
      </pre>
    </ScrollArea>
  )
}

export function JsonBlock({
  value,
  className = "max-h-80",
}: {
  readonly value: unknown
  readonly className?: string
}) {
  const json = useMemo(() => {
    try {
      return JSON.stringify(value, null, 2) ?? "undefined"
    } catch {
      return String(value)
    }
  }, [value])
  return <CodeBlock code={json} language="json" className={className} />
}
