import { cn } from "cn"
import { useMemo } from "react"
import type { BundledLanguage } from "shiki"
import {
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockFooter,
  CodeBlock as CodeBlockFrame,
  CodeBlockLine,
} from "@/components/ui/code-block"
import { linkLocalUrls, requestPreview } from "@/features/browser/browser"
import { usePaneOwner } from "@/features/layout/pane"
import { CodeLine } from "@/components/CodeLine"
import { isMac } from "@/lib/shortcuts"
import { useHighlightedLines } from "@/lib/highlighter"
import { type AnsiSegment, parseAnsi } from "./ansi.ts"

const FLAT =
  "rounded-none border-0 bg-transparent dark:bg-transparent [&_pre[data-slot=code-block-content]]:px-0 [&_pre[data-slot=code-block-content]]:py-1.5"

export function CodeBlock({
  code,
  language,
  firstLine,
  maxLines = 400,
  className,
}: {
  readonly code: string
  readonly language: BundledLanguage | undefined
  readonly firstLine?: number
  readonly maxLines?: number
  readonly className?: string
}) {
  const all = useMemo(() => code.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n"), [code])
  const lines = useMemo(() => all.slice(0, maxLines), [all, maxLines])
  const tokens = useHighlightedLines(lines, language)
  return (
    <CodeBlockFrame size="sm" className={cn(FLAT, className)}>
      <CodeBlockActions>
        <CodeBlockCopyButton value={code} />
      </CodeBlockActions>
      <CodeBlockContent
        lineNumbers={firstLine !== undefined}
        startLine={firstLine ?? 1}
        className="leading-5"
      >
        {lines.map((line, position) => (
          <CodeBlockLine key={position}>
            <CodeLine text={line} tokens={tokens?.[position]} />
          </CodeBlockLine>
        ))}
      </CodeBlockContent>
      {all.length > lines.length && (
        <CodeBlockFooter className="px-0! pb-1.5! text-xs">
          {all.length - lines.length} more lines not shown
        </CodeBlockFooter>
      )}
    </CodeBlockFrame>
  )
}

export function TerminalOutput({
  text,
  className,
  links = false,
}: {
  readonly text: string
  readonly className?: string
  readonly links?: boolean
}) {
  const segments = useMemo(() => parseAnsi(text), [text])
  const pieces = useMemo(() => (links ? linkLocalUrls(segments) : undefined), [links, segments])
  return (
    <CodeBlockFrame size="sm" className={cn(FLAT, "text-muted-foreground", className)}>
      {segments.length > 0 && (
        <CodeBlockActions>
          <CodeBlockCopyButton value={segments.map((segment) => segment.text).join("")} />
        </CodeBlockActions>
      )}
      <CodeBlockContent wrap className="max-h-96 break-all">
        {segments.length === 0 ? (
          <span className="text-muted-foreground">(no output)</span>
        ) : (
          <span>
            {segments.map((segment, position) => (
              <span key={position} className={segmentClass(segment)}>
                {pieces === undefined
                  ? segment.text
                  : pieces[position]?.map((piece, index) =>
                      piece.url === undefined ? (
                        piece.text
                      ) : (
                        <LocalLink key={index} url={piece.url}>
                          {piece.text}
                        </LocalLink>
                      ),
                    )}
              </span>
            ))}
          </span>
        )}
      </CodeBlockContent>
    </CodeBlockFrame>
  )
}

const segmentClass = (segment: AnsiSegment) =>
  cn(
    segment.color,
    segment.bold && "font-bold",
    segment.dim && "opacity-70",
    segment.underline && "underline",
  )

function LocalLink({ url, children }: { readonly url: string; readonly children: string }) {
  const owner = usePaneOwner()
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      title={`Preview ${url} (${isMac() ? "⌘-click" : "Ctrl+click"}: open in my browser)`}
      className="text-file-ref underline decoration-dotted underline-offset-2 hover:decoration-solid"
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey) return
        if (requestPreview(owner, url)) event.preventDefault()
      }}
    >
      {children}
    </a>
  )
}
