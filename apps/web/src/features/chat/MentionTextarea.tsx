import { cn } from "cn"
import { type ComponentProps, useRef } from "react"
import { InputGroupTextarea } from "@/components/ui/input-group"
import { splitBlanks } from "@/features/library/blanks"
import { type SpokenWord, spokenText } from "@/features/voice/transcript"
import { splitMentions } from "./fileMention.ts"
import { FileTypeIcon } from "./FileTypeIcon.tsx"

const END_OF_TEXT = "\u200b"

export interface SpokenWords {
  readonly start: number
  readonly words: ReadonlyArray<SpokenWord>
}

function Written({
  text,
  mentions,
  blanks,
}: {
  readonly text: string
  readonly mentions: ReadonlyArray<string>
  readonly blanks: ReadonlyArray<string>
}) {
  return splitMentions(text, new Set(mentions)).map((segment, index) =>
    segment.kind === "text" ? (
      splitBlanks(segment.text, blanks).map((part, at) =>
        part.kind === "plain" ? (
          part.text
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

export function MentionTextarea({
  className,
  value,
  onScroll,
  mentions,
  blanks,
  spoken,
  ...props
}: ComponentProps<typeof InputGroupTextarea> & {
  readonly mentions: ReadonlyArray<string>
  readonly blanks: ReadonlyArray<string>
  readonly spoken?: SpokenWords | undefined
}) {
  const mirror = useRef<HTMLDivElement>(null)
  const text = typeof value === "string" ? value : ""
  const spokenFrom = spoken?.start ?? text.length
  const spokenTo = spokenFrom + spokenText(spoken?.words ?? []).length

  return (
    <div className="relative flex w-full flex-1">
      <div
        ref={mirror}
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 overflow-hidden px-4 pt-3.5 pb-2 text-base wrap-break-word whitespace-pre-wrap text-foreground [scrollbar-gutter:stable] md:text-sm",
          props.disabled === true && "opacity-50",
        )}
      >
        <Written text={text.slice(0, spokenFrom)} mentions={mentions} blanks={blanks} />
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
        <Written text={text.slice(spokenTo)} mentions={mentions} blanks={blanks} />
        {END_OF_TEXT}
      </div>
      <InputGroupTextarea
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
