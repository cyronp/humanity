import { cn } from "cn"
import { Plus } from "lucide-react"
import { type KeyboardEvent, useRef, useState } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Markdown } from "@/features/chat/Markdown"
import {
  addTasks,
  type NoteSegment,
  noteSegments,
  replaceLines,
  setTaskText,
  toggleTask,
} from "./checklist.ts"

interface Editing {
  readonly kind: "text" | "task"
  readonly line: number
  readonly count: number
}

const ROW = "flex min-h-7 items-start gap-2.5 rounded-lg px-2.5 py-1 text-sm hover:bg-foreground/5"
const FIELD =
  "block field-sizing-content w-full resize-none bg-transparent p-0 leading-5 outline-none"

const focusEnd = (field: HTMLTextAreaElement | null) => {
  if (field === null || document.activeElement === field) return
  field.focus()
  field.setSelectionRange(field.value.length, field.value.length)
}

export function NotesList({
  text,
  onChange,
  onLeave,
}: {
  readonly text: string
  readonly onChange: (next: string) => void
  readonly onLeave: () => void
}) {
  const [editing, setEditing] = useState<Editing>()
  const [draft, setDraft] = useState("")
  const adding = useRef<HTMLTextAreaElement>(null)

  const lines = text.split("\n")
  const prose = editing?.kind === "text" ? editing : undefined
  const before = prose === undefined ? text : lines.slice(0, prose.line).join("\n")
  const after = prose === undefined ? "" : lines.slice(prose.line + prose.count).join("\n")

  const leave = () => {
    setEditing(undefined)
    onLeave()
  }

  const add = (notes: string) => {
    if (notes.trim() !== "") onChange(addTasks(text, notes))
    setDraft("")
  }

  const onTaskKey = (
    event: KeyboardEvent<HTMLTextAreaElement>,
    task: Extract<NoteSegment, { kind: "task" }>,
  ) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === "Escape") {
      event.stopPropagation()
      event.currentTarget.blur()
    }
    if (event.key === "Enter") {
      event.preventDefault()
      if (task.text.trim() === "") return
      const at = event.currentTarget.selectionStart
      const rest = task.text.slice(event.currentTarget.selectionEnd)
      const kept = setTaskText(text, task.line, task.text.slice(0, at))
      const indent = " ".repeat(task.indent)
      const own = kept.split("\n")[task.line] ?? ""
      onChange(replaceLines(kept, task.line, 1, `${own}\n${indent}- [ ] ${rest}`))
      setEditing({ kind: "task", line: task.line + 1, count: 1 })
    }
    if (event.key === "Backspace" && task.text === "") {
      event.preventDefault()
      onChange(replaceLines(text, task.line, 1, null))
      const previous = noteSegments(text).findLast(
        (segment) => segment.kind === "task" && segment.line < task.line,
      )
      if (previous === undefined) {
        setEditing(undefined)
        adding.current?.focus()
      } else setEditing({ kind: "task", line: previous.line, count: 1 })
    }
  }

  const row = (segment: NoteSegment, offset: number) => {
    const line = segment.line + offset
    if (segment.kind === "text") {
      return (
        <div
          key={`text-${line}`}
          role="group"
          tabIndex={0}
          aria-label="Note, focus to edit"
          className={cn(ROW, "cursor-text outline-none")}
          onFocus={(event) => {
            if (event.target === event.currentTarget)
              setEditing({ kind: "text", line, count: segment.count })
          }}
        >
          <div className="min-w-0 flex-1">
            <Markdown text={segment.text} />
          </div>
        </div>
      )
    }
    const task = { ...segment, line }
    const open = editing?.kind === "task" && editing.line === line
    const name = segment.text === "" ? "Empty note" : segment.text
    return (
      <div
        key={`task-${line}`}
        className={ROW}
        style={{ paddingLeft: `calc(var(--spacing) * 2.5 + ${segment.indent * 0.5}rem)` }}
      >
        <Checkbox
          aria-label={name}
          checked={segment.done}
          onCheckedChange={() => onChange(toggleTask(text, line))}
          className="mt-0.5"
        />
        {open ? (
          <textarea
            ref={focusEnd}
            rows={1}
            aria-label="Note"
            value={segment.text}
            className={FIELD}
            onChange={(event) => onChange(setTaskText(text, line, event.target.value))}
            onKeyDown={(event) => onTaskKey(event, task)}
            onBlur={leave}
          />
        ) : (
          <div
            role="group"
            tabIndex={0}
            aria-label={`${name}, focus to edit`}
            className={cn(
              "min-h-5 min-w-0 flex-1 cursor-text line-through decoration-transparent transition-[color,text-decoration-color] duration-200 ease-out outline-none",
              segment.done && "text-muted-foreground decoration-current",
            )}
            onFocus={(event) => {
              if (event.target === event.currentTarget) setEditing({ kind: "task", line, count: 1 })
            }}
          >
            <Markdown text={segment.text} />
          </div>
        )}
      </div>
    )
  }

  return (
    <ScrollArea className="min-h-0 flex-1" viewportClassName="p-1 [&>div]:flex! [&>div]:flex-col">
      {noteSegments(before).map((segment) => row(segment, 0))}
      {prose !== undefined && (
        <div className={ROW}>
          <textarea
            ref={focusEnd}
            rows={1}
            aria-label="Note"
            value={lines.slice(prose.line, prose.line + prose.count).join("\n")}
            className={FIELD}
            onChange={(event) => {
              const next = event.target.value
              onChange(replaceLines(text, prose.line, prose.count, next))
              setEditing({ ...prose, count: next.split("\n").length })
            }}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return
              event.stopPropagation()
              event.currentTarget.blur()
            }}
            onBlur={leave}
          />
        </div>
      )}
      {prose !== undefined &&
        noteSegments(after).map((segment) => row(segment, prose.line + prose.count))}
      <label className={cn(ROW, "cursor-text")}>
        <Plus aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <textarea
          ref={adding}
          rows={1}
          aria-label="Add a note"
          placeholder="Add a note"
          value={draft}
          className={cn(FIELD, "placeholder:text-muted-foreground")}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
            event.preventDefault()
            add(draft)
          }}
          onBlur={() => {
            add(draft)
            onLeave()
          }}
        />
      </label>
    </ScrollArea>
  )
}
