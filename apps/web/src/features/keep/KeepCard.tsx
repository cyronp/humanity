import { cn } from "cn"
import { Bookmark, Brain, Plus } from "lucide-react"
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react"
import { InlineError } from "@/components/InlineError"
import { Pills } from "@/components/Pills"
import { Button } from "@/components/ui/button"
import { KEEP_LABELS, KEEP_LIMITS, type KeepKind } from "./keeping.ts"
import { AGENTS_FILE, CLAUDE_FILE } from "./rules.ts"
import { type KeepOptions, useKeep } from "./useKeep.ts"

export const KEEP_ICONS: Readonly<Record<KeepKind, ReactNode>> = {
  rule: <Brain className="size-3.5" />,
  bookmark: <Bookmark className="size-3.5" />,
}

const PLACEHOLDER: Readonly<Record<KeepKind, string>> = {
  rule: "Use npm for this project",
  bookmark: "Name it, to find it again",
}

const REACH: Readonly<Record<KeepKind, string>> = {
  rule: `Goes in this project's ${AGENTS_FILE} or ${CLAUDE_FILE}, for you to commit.`,
  bookmark: "Only for you, in your bookmarks.",
}

const FIELD =
  "field-sizing-content w-full resize-none bg-transparent outline-none placeholder:text-muted-foreground/70"

const intoView = (card: HTMLElement) => card.scrollIntoView({ block: "nearest" })

/** One thing worth keeping, written where it came from. */
export function KeepCard({
  className,
  show = intoView,
  ...options
}: KeepOptions & {
  readonly className?: string | undefined
  /** Brings the opened card into view. */
  readonly show?: ((card: HTMLElement) => void) | undefined
}) {
  const form = useKeep(options)
  const { kind } = form
  const { kinds, onDone } = options
  const [noted, setNoted] = useState(form.note !== "")
  const card = useRef<HTMLElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const reveal = useEffectEvent(show)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (card.current !== null) reveal(card.current)
    })
    const text = field.current
    text?.focus({ preventScroll: true })
    text?.setSelectionRange(text.value.length, text.value.length)
    return () => cancelAnimationFrame(frame)
  }, [])
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || event.defaultPrevented) return
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      onDone()
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      event.stopPropagation()
      if (!form.pending) void form.keep()
    }
  }
  return (
    <section
      ref={card}
      aria-label="Keep this"
      onKeyDown={onKeyDown}
      className={cn(
        "flex min-w-0 scroll-mt-16 scroll-mb-(--dock,1rem) flex-col border text-left smooth-16",
        className,
      )}
    >
      {kinds.length > 1 && (
        <Pills
          label="Keep it as"
          className="p-2 pb-0"
          value={kind}
          onChange={form.setKind}
          options={kinds.map((value) => ({
            value,
            label: KEEP_LABELS[value],
            icon: KEEP_ICONS[value],
          }))}
        />
      )}
      <div className="flex min-w-0 flex-col gap-2 px-4 pt-3 pb-3.5">
        <textarea
          ref={field}
          rows={1}
          aria-label={KEEP_LABELS[kind]}
          value={form.text}
          maxLength={KEEP_LIMITS[kind]}
          placeholder={PLACEHOLDER[kind]}
          onChange={(event) => form.setText(event.target.value)}
          className={cn(FIELD, "max-h-60 text-sm leading-6 font-medium")}
        />
        {kind === "bookmark" &&
          (noted ? (
            <textarea
              rows={1}
              aria-label="Note"
              autoFocus={form.note === ""}
              value={form.note}
              maxLength={2_000}
              placeholder="A note for later"
              onChange={(event) => form.setNote(event.target.value)}
              className={cn(FIELD, "max-h-48 text-2sm leading-5 text-muted-foreground")}
            />
          ) : (
            <Button
              size="xs"
              variant="muted"
              className="-ml-1.5 w-fit"
              onClick={() => setNoted(true)}
            >
              <Plus />
              Add a note
            </Button>
          ))}
        <p className="pt-1 text-2sm text-muted-foreground">{REACH[kind]}</p>
      </div>
      {form.error !== undefined && <InlineError className="px-4 pb-2">{form.error}</InlineError>}
      <div className="flex items-center gap-1.5 p-2 pt-0">
        <Button
          size="sm"
          variant="muted"
          className="ml-auto"
          disabled={form.pending}
          onClick={() => onDone()}
        >
          Cancel
        </Button>
        <Button size="sm" disabled={form.pending} onClick={() => void form.keep()}>
          {kind === "rule" ? "Add the rule" : "Keep"}
        </Button>
      </div>
    </section>
  )
}
