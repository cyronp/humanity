export type NoteSegment =
  | { readonly kind: "text"; readonly text: string }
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
  const flush = () => {
    if (prose.some((line) => line.trim() !== "")) {
      segments.push({ kind: "text", text: prose.join("\n") })
    }
    prose = []
  }
  text.split("\n").forEach((line, index) => {
    const task = TASK.exec(line)
    if (task === null) {
      prose.push(line)
      return
    }
    flush()
    segments.push({
      kind: "task",
      line: index,
      done: task[2] !== " ",
      indent: (task[1] ?? "").length,
      text: task[3] ?? "",
    })
  })
  flush()
  return segments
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
