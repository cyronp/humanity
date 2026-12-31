import { cn } from "cn"
import { type ComponentProps, type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { InputGroupTextarea } from "@/components/ui/input-group"
import { splitBlanks } from "@/features/library/blanks"
import { type SpokenWord, spokenText } from "@/features/voice/transcript"
import { splitMentions } from "./fileMention.ts"
import { FileTypeIcon } from "./FileTypeIcon.tsx"
import { draftTokens } from "./richText.ts"

const END_OF_TEXT = "\u200b"

export interface SpokenWords {
  readonly start: number
  readonly words: ReadonlyArray<SpokenWord>
}

function Written({
  text,
  mentions,
  blanks,
  skills,
}: {
  readonly text: string
  readonly mentions: ReadonlyArray<string>
  readonly blanks: ReadonlyArray<string>
  readonly skills: ReadonlySet<string>
}) {
  return splitMentions(text, new Set(mentions)).map((segment, index) =>
    segment.kind === "text" ? (
      splitBlanks(segment.text, blanks).map((part, at) =>
        part.kind === "plain" ? (
          <DraftText key={at} text={part.text} skills={skills} />
        ) : (
          <span key={at} className="rounded-sm bg-primary/15 ring-1 ring-primary/30">
            {part.text}
          </span>
        ),
      )
    ) : (
      <span key={index} className="text-file-ref">
        <span className="relative text-transparent">
          @
          <FileTypeIcon
            path={segment.path}
            tight
            className="absolute top-1/2 right-[0.153em] size-[0.85em] -translate-y-1/2"
          />
        </span>
        {segment.text.slice(1)}
      </span>
    ),
  )
}

function DraftText({
  text,
  skills,
}: {
  readonly text: string
  readonly skills: ReadonlySet<string>
}) {
  return draftTokens(text, skills).map((token, index) =>
    token.kind === "text" ? (
      token.text
    ) : (
      <span
        key={index}
        className={token.kind === "link" ? "text-file-ref" : "rounded-sm bg-foreground/10"}
      >
        {token.text}
      </span>
    ),
  )
}

const NO_SKILLS: ReadonlySet<string> = new Set()

export function MentionTextarea({
  className,
  value,
  onScroll,
  mentions,
  blanks,
  skills = NO_SKILLS,
  spoken,
  leading,
  style,
  ...props
}: ComponentProps<typeof InputGroupTextarea> & {
  readonly mentions: ReadonlyArray<string>
  readonly blanks: ReadonlyArray<string>
  readonly skills?: ReadonlySet<string>
  readonly spoken?: SpokenWords | undefined
  readonly leading?: ReactNode
}) {
  const mirror = useRef<HTMLDivElement>(null)
  const prefix = useRef<HTMLDivElement>(null)
  const [indent, setIndent] = useState(0)
  const hasPrefix = leading != null
  // Indent just the first line by the visible quote width. The overlay and the
  // native caret must wrap at the same positions, even when the pane resizes.
  useLayoutEffect(() => {
    const element = prefix.current
    if (!element) return
    const measure = () => setIndent(element.getBoundingClientRect().width)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [hasPrefix])
  const textIndent = hasPrefix ? indent : undefined
  const text = typeof value === "string" ? value : ""
  const spokenFrom = spoken?.start ?? text.length
  const spokenTo = spokenFrom + spokenText(spoken?.words ?? []).length

  return (
    <div className="relative flex w-full flex-1">
      <div
        ref={mirror}
        style={{ textIndent }}
        className={cn(
          "pointer-events-none absolute inset-0 overflow-hidden px-4 pt-3.5 pb-2 text-base wrap-break-word whitespace-pre-wrap text-foreground [scrollbar-gutter:stable] md:text-sm",
          props.disabled === true && "opacity-50",
        )}
      >
        {hasPrefix && (
          <div
            ref={prefix}
            className="pointer-events-auto absolute top-3.5 left-4 z-10 flex max-w-[60%] items-center pr-2 indent-0"
          >
            {leading}
          </div>
        )}
        <span aria-hidden>
          <Written
            text={text.slice(0, spokenFrom)}
            mentions={mentions}
            blanks={blanks}
            skills={skills}
          />
          {spoken?.words.map((word, index) => (
            <span
              key={index}
              className={cn(
                "transition-colors duration-300 motion-reduce:transition-none",
                !word.settled && "text-foreground/40",
              )}
            >
              {word.text}
            </span>
          ))}
          <Written
            text={text.slice(spokenTo)}
            mentions={mentions}
            blanks={blanks}
            skills={skills}
          />
          {END_OF_TEXT}
        </span>
      </div>
      <InputGroupTextarea
        style={{ ...style, textIndent }}
        value={value}
        spellCheck={false}
        onScroll={(event) => {
          if (mirror.current !== null) mirror.current.scrollTop = event.currentTarget.scrollTop
          onScroll?.(event)
        }}
        className={cn(
          "relative px-4 pt-3.5 md:text-sm text-transparent caret-foreground [scrollbar-gutter:stable] selection:bg-file-ref/25 selection:text-transparent",
          className,
        )}
        {...props}
      />
    </div>
  )
}
