export const EDITOR_LINE_HEIGHT = 1.55

export const editorFontFamily = (family: string | null) =>
  family === null ? "var(--font-mono)" : `${JSON.stringify(family)}, var(--font-mono)`
