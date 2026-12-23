import { type BlameRange, UNCOMMITTED_SHA } from "@humanity/contracts"
import { computeHunks } from "@humanity/diff"
import {
  type EditorState,
  type Extension,
  RangeSet,
  StateEffect,
  StateField,
} from "@codemirror/state"
import { EditorView, gutter, GutterMarker } from "@codemirror/view"

export interface GitState {
  readonly head: string | null
  readonly blame: ReadonlyArray<BlameRange> | null
}

export const NO_GIT_STATE: GitState = { head: null, blame: null }

export const setGitState = StateEffect.define<GitState>()

const MAX_COMPARED_CHARS = 400_000

export const gitStateField = StateField.define<GitState>({
  create: () => NO_GIT_STATE,
  update: (value, transaction) => {
    for (const effect of transaction.effects) {
      if (effect.is(setGitState)) return effect.value
    }
    return value
  },
})

export type LineChange = "added" | "modified" | "deleted"

const normalized = (text: string) => text.replace(/\r\n/g, "\n")

export const lineChanges = (head: string, current: string): ReadonlyMap<number, LineChange> => {
  const changes = new Map<number, LineChange>()
  if (head.length > MAX_COMPARED_CHARS || current.length > MAX_COMPARED_CHARS) return changes
  for (const hunk of computeHunks(normalized(head), normalized(current), { context: 0 })) {
    if (hunk.newLines === 0) {
      changes.set(Math.max(1, hunk.newStart - 1), "deleted")
      continue
    }
    const kind: LineChange = hunk.oldLines === 0 ? "added" : "modified"
    for (let line = hunk.newStart; line < hunk.newStart + hunk.newLines; line++) {
      changes.set(line, kind)
    }
  }
  return changes
}

class ChangeMarker extends GutterMarker {
  constructor(readonly kind: LineChange) {
    super()
  }
  override eq(other: GutterMarker): boolean {
    return other instanceof ChangeMarker && other.kind === this.kind
  }
  override toDOM(): Node {
    const element = document.createElement("div")
    element.className = `cm-git-change cm-git-${this.kind}`
    return element
  }
}

const MARKERS: Readonly<Record<LineChange, ChangeMarker>> = {
  added: new ChangeMarker("added"),
  modified: new ChangeMarker("modified"),
  deleted: new ChangeMarker("deleted"),
}

const changeMarkersOf = (state: EditorState): RangeSet<GutterMarker> => {
  const { head } = state.field(gitStateField)
  if (head === null) return RangeSet.empty
  const changes = lineChanges(head, state.doc.toString())
  const ranges = [...changes.entries()]
    .filter(([line]) => line <= state.doc.lines)
    .sort(([a], [b]) => a - b)
    .map(([line, kind]) => MARKERS[kind].range(state.doc.line(line).from))
  return RangeSet.of(ranges)
}

const changeMarkersField = StateField.define<RangeSet<GutterMarker>>({
  create: changeMarkersOf,
  update: (value, transaction) =>
    transaction.docChanged || transaction.effects.some((effect) => effect.is(setGitState))
      ? changeMarkersOf(transaction.state)
      : value,
})

const UNITS: ReadonlyArray<readonly [number, string]> = [
  [365 * 86_400, "y"],
  [30 * 86_400, "mo"],
  [7 * 86_400, "w"],
  [86_400, "d"],
  [3_600, "h"],
  [60, "m"],
]

export const blameAge = (time: number, now: number): string => {
  const seconds = Math.max(0, Math.round(now / 1000 - time))
  for (const [size, unit] of UNITS) {
    if (seconds >= size) return `${Math.floor(seconds / size)}${unit} ago`
  }
  return "just now"
}

export const blameLabel = (range: BlameRange, now: number): string =>
  range.sha === UNCOMMITTED_SHA
    ? "Not committed yet"
    : `${range.author} · ${blameAge(range.time, now)}`

export const blameInitial = (author: string): string => (author.trim().at(0) ?? "?").toUpperCase()

const blameAvatar = (range: BlameRange): HTMLElement => {
  const holder = document.createElement("span")
  holder.className = "cm-git-blame-avatar"
  if (range.sha === UNCOMMITTED_SHA) {
    holder.classList.add("cm-git-blame-avatar-none")
    return holder
  }
  const initial = blameInitial(range.author)
  if (range.avatarUrl === null) {
    holder.textContent = initial
    return holder
  }
  const image = document.createElement("img")
  image.src = range.avatarUrl
  image.alt = ""
  image.loading = "lazy"
  image.referrerPolicy = "no-referrer"
  image.onerror = () => {
    image.remove()
    holder.textContent = initial
  }
  holder.append(image)
  return holder
}

class BlameMarker extends GutterMarker {
  constructor(
    readonly blamed: BlameRange,
    readonly now: number,
  ) {
    super()
  }
  override eq(other: GutterMarker): boolean {
    return other instanceof BlameMarker && other.blamed === this.blamed
  }
  override toDOM(): Node {
    const element = document.createElement("div")
    element.className = "cm-git-blame-entry"
    const label = document.createElement("span")
    label.className = "cm-git-blame-label"
    label.textContent = blameLabel(this.blamed, this.now)
    element.append(blameAvatar(this.blamed), label)
    element.title =
      this.blamed.sha === UNCOMMITTED_SHA
        ? "Changed since the last commit"
        : `${this.blamed.sha.slice(0, 8)} ${this.blamed.summary}\n${this.blamed.author}, ${new Date(this.blamed.time * 1000).toLocaleString()}`
    return element
  }
}

const blameMarkersOf = (state: EditorState): RangeSet<GutterMarker> => {
  const { blame } = state.field(gitStateField)
  if (blame === null) return RangeSet.empty
  const now = Date.now()
  return RangeSet.of(
    blame
      .filter((range) => range.startLine <= state.doc.lines)
      .map((range) => new BlameMarker(range, now).range(state.doc.line(range.startLine).from)),
  )
}

const blameMarkersField = StateField.define<RangeSet<GutterMarker>>({
  create: blameMarkersOf,
  update: (value, transaction) =>
    transaction.effects.some((effect) => effect.is(setGitState))
      ? blameMarkersOf(transaction.state)
      : value.map(transaction.changes),
})

const gitTheme = EditorView.theme({
  ".cm-git-gutter": { width: "3px", marginRight: "2px" },
  ".cm-git-change": { width: "3px", height: "100%" },
  ".cm-git-added": { backgroundColor: "color-mix(in oklab, var(--git-added) 55%, transparent)" },
  ".cm-git-modified": {
    backgroundColor: "color-mix(in oklab, var(--git-modified) 70%, transparent)",
  },
  ".cm-git-deleted": {
    height: "0",
    borderTop: "4px solid transparent",
    borderBottom: "4px solid transparent",
    borderLeft: "5px solid var(--destructive)",
    position: "relative",
    top: "calc(100% - 4px)",
  },
  ".cm-git-blame": { width: "13rem" },
  ".cm-git-blame-entry": {
    width: "13rem",
    paddingRight: "0.75rem",
    display: "flex",
    alignItems: "center",
    gap: "0.4rem",
    fontSize: "0.85em",
  },
  ".cm-git-blame-label": {
    minWidth: "0",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    opacity: "0.8",
  },
  ".cm-git-blame-avatar": {
    flex: "none",
    boxSizing: "border-box",
    width: "16px",
    height: "16px",
    borderRadius: "9999px",
    overflow: "hidden",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    fontSize: "9px",
    fontWeight: "600",
    lineHeight: "1",
    backgroundColor: "color-mix(in oklab, var(--foreground) 14%, transparent)",
    color: "var(--foreground)",
  },
  ".cm-git-blame-avatar img": { width: "100%", height: "100%", objectFit: "cover" },
  ".cm-git-blame-avatar-none": {
    backgroundColor: "transparent",
    border: "1px dashed color-mix(in oklab, var(--foreground) 40%, transparent)",
  },
})

export const gitExtension = (blame: boolean): Extension => [
  gitStateField,
  changeMarkersField,
  blame
    ? [
        blameMarkersField,
        gutter({
          class: "cm-git-blame",
          markers: (view) => view.state.field(blameMarkersField),
        }),
      ]
    : [],
  gutter({
    class: "cm-git-gutter",
    markers: (view) => view.state.field(changeMarkersField),
  }),
  gitTheme,
]
