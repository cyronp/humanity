import { useAtomValue } from "@effect/atom-react"
import type { SessionId } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { CodeLine } from "@/components/CodeLine"
import { languageForPath, useHighlightedLines } from "@/lib/highlighter"
import { isDisplayableImagePath } from "./chatLinks.ts"
import { excerptOf } from "./excerpt.ts"
import { localImage } from "./imageGallery.ts"
import { ImagePreview } from "./ImagePreview.tsx"
import { excerptAtom } from "./richAtoms.ts"

export function FileCard({
  sessionId,
  path,
  line,
}: {
  readonly sessionId: SessionId
  readonly path: string
  readonly line: number | null
}) {
  return line === null && isDisplayableImagePath(path) ? (
    <ImagePreview image={localImage(sessionId, { _tag: "workspace", path, displayPath: path })} />
  ) : (
    <TextCard sessionId={sessionId} path={path} line={line} />
  )
}

function TextCard({
  sessionId,
  path,
  line,
}: {
  readonly sessionId: SessionId
  readonly path: string
  readonly line: number | null
}) {
  const result = useAtomValue(excerptAtom(`${sessionId}/${path}`))
  const file = AsyncResult.isSuccess(result) ? result.value : undefined
  return (
    <>
      <p className="font-mono wrap-anywhere">
        {path}
        {line !== null && <span className="text-muted-foreground">:{line}</span>}
      </p>
      {file?._tag === "Text" && file.content.trim() !== "" && (
        <Excerpt path={path} content={file.content} line={line} />
      )}
    </>
  )
}

function Excerpt({
  path,
  content,
  line,
}: {
  readonly path: string
  readonly content: string
  readonly line: number | null
}) {
  const { first, lines } = excerptOf(content, line)
  const tokens = useHighlightedLines(lines, languageForPath(path))
  return (
    <div className="-mx-1 overflow-hidden rounded-md bg-background/60 py-1.5 font-mono text-[0.6875rem] leading-relaxed">
      {lines.map((text, index) => (
        <div
          key={index}
          className={cn("flex gap-2.5 px-2", first + index === line && "bg-file-ref/12")}
        >
          <span className="w-7 shrink-0 text-right text-muted-foreground/70 tabular-nums">
            {first + index}
          </span>
          <span className="min-w-0 truncate whitespace-pre">
            <CodeLine text={text} tokens={tokens?.[index]} />
          </span>
        </div>
      ))}
    </div>
  )
}
