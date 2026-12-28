export type NoteSegment =
  | {
      readonly kind: "text"
      readonly line: number
      readonly count: number
      readonly text: string
    }
  | {
      readonly kind: "task"
      readonly line: number
      readonly done: boolean
      readonly indent: number
      readonly text: string
    }

const TASK = /^(\s*)[-*+] \[( |x|X)\] (.*)$/

export const noteSegments = (text: string): ReadonlyArray<NoteSegment> => {
  const segments: Array<NoteSegment> = []
  let prose: Array<string> = []
  const flush = (end: number) => {
    const first = prose.findIndex((line) => line.trim() !== "")
    if (first !== -1) {
      const last = prose.findLastIndex((line) => line.trim() !== "")
      segments.push({
        kind: "text",
        line: end - prose.length + first,
        count: last - first + 1,
        text: prose.slice(first, last + 1).join("\n"),
      })
    }
    prose = []
  }
  const lines = text.split("\n")
  lines.forEach((line, index) => {
    const task = TASK.exec(line)
    if (task === null) {
      prose.push(line)
      return
    }
    flush(index)
    segments.push({
      kind: "task",
      line: index,
      done: task[2] !== " ",
      indent: (task[1] ?? "").length,
      text: task[3] ?? "",
    })
  })
  flush(lines.length)
  return segments
}

/** Puts `next` in place of `count` lines from `line`; `null` takes them out. */
export const replaceLines = (
  text: string,
  line: number,
  count: number,
  next: string | null,
): string => {
  const lines = text.split("\n")
  lines.splice(line, count, ...(next === null ? [] : next.split("\n")))
  return lines.join("\n")
}

export const setTaskText = (text: string, line: number, next: string): string => {
  const mark = /^\s*[-*+] \[(?: |x|X)\] /.exec(text.split("\n")[line] ?? "")?.[0]
  return mark === undefined
    ? text
    : replaceLines(text, line, 1, `${mark}${next.replaceAll("\n", " ")}`)
}

export const addTasks = (text: string, notes: string): string => {
  const tasks = notes
    .split("\n")
    .map((note) => note.trim())
    .filter((note) => note !== "")
    .map((note) => (TASK.test(note) ? note : `- [ ] ${note.replace(/^[-*+] /, "")}`))
  if (tasks.length === 0) return text
  const kept = text.trimEnd()
  return [...(kept === "" ? [] : [kept]), ...tasks].join("\n")
}

export const toggleTask = (text: string, line: number): string =>
  text
    .split("\n")
    .map((current, index) =>
      index === line
        ? current.replace(
            /^(\s*[-*+] \[)( |x|X)(\])/,
            (_, open: string, mark: string, close: string) =>
              `${open}${mark === " " ? "x" : " "}${close}`,
          )
        : current,
    )
    .join("\n")

export const taskCounts = (text: string): { readonly done: number; readonly total: number } => {
  const tasks = noteSegments(text).filter((segment) => segment.kind === "task")
  return { done: tasks.filter((task) => task.done).length, total: tasks.length }
}
