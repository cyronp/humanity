import { cn } from "cn"
import { ChevronRight } from "lucide-react"
import { useMemo, useState } from "react"
import { CopyButton } from "@/components/CopyButton"
import { requestOpenFile } from "@/features/files/openRequest"
import { findFileLinks, pathInFolder } from "@/features/terminal/fileLinks"
import { useChatThread } from "./chatThread.ts"
import { FileCard } from "./FileCard.tsx"
import { useResolvedFile } from "./FileReference.tsx"
import { InlineAction } from "./InlineAction.tsx"
import { LinkHover } from "./LinkHover.tsx"
import { parseTrace } from "./stackTrace.ts"
import type { Session } from "@humanity/contracts"

const FILE_SCHEME = /file:\/\/(?:\/(?=[a-z]:))?/gi

export function StackTrace({ text }: { readonly text: string }) {
  const entries = useMemo(() => parseTrace(text), [text])
  return (
    <div className="group/trace relative my-1 rounded-lg border border-border/60 bg-background/60 py-2 pr-9 pl-3 font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap">
      {entries === undefined
        ? text
        : entries.map((entry, index) =>
            entry.kind === "library" ? (
              <LibraryLines key={index} frames={entry.frames} lines={entry.lines} />
            ) : (
              (entry.kind === "line" ? [entry.text] : entry.lines).map((line, at) => (
                <TraceLine key={`${index}.${at}`} line={line} muted={false} />
              ))
            ),
          )}
      <CopyButton
        text={text}
        label="Copy"
        className="absolute top-1.5 right-1.5 opacity-0 transition-opacity group-focus-within/trace:opacity-100 group-hover/trace:opacity-100 pointer-coarse:opacity-100"
      />
    </div>
  )
}

function LibraryLines({
  frames,
  lines,
}: {
  readonly frames: number
  readonly lines: ReadonlyArray<string>
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1 rounded-sm font-sans text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
        {frames === 1 ? "1 library line" : `${frames} library lines`}
      </button>
      {open && lines.map((line, index) => <TraceLine key={index} line={line} muted />)}
    </>
  )
}

function TraceLine({ line, muted }: { readonly line: string; readonly muted: boolean }) {
  const session = useChatThread()
  const [link] = useMemo(
    () => findFileLinks(line.replace(FILE_SCHEME, (scheme) => " ".repeat(scheme.length))),
    [line],
  )
  return (
    <div className={cn("min-h-[1lh]", muted && "text-muted-foreground")}>
      {session === null || link === undefined ? (
        line
      ) : (
        <>
          {line.slice(0, link.start)}
          <TraceFile session={session} path={link.path} line={link.line}>
            {line.slice(link.start, link.end)}
          </TraceFile>
          {line.slice(link.end)}
        </>
      )}
    </div>
  )
}

function TraceFile({
  session,
  path,
  line,
  children,
}: {
  readonly session: Session
  readonly path: string
  readonly line: number
  readonly children: string
}) {
  const folder = session.worktreePath
  const resolved = useResolvedFile(session, pathInFolder(path, folder, folder))
  if (resolved === undefined) return children
  return (
    <LinkHover card={<FileCard sessionId={session.id} path={resolved} line={line} />}>
      <InlineAction onPress={() => requestOpenFile(session.id, resolved, line)}>
        {children}
      </InlineAction>
    </LinkHover>
  )
}
