import {
  EXTERNAL_EDITOR_NAMES,
  EXTERNAL_EDITOR_TEMPLATES,
  type EditorPreferences,
  isEditorUrlTemplate,
  trimTrailing,
} from "@humanity/contracts"

export interface ExternalEditorChoice {
  readonly name: string
  readonly template: string | undefined
}

export const externalEditorOf = (
  preferences: Pick<EditorPreferences, "externalEditor" | "externalEditorUrl">,
): ExternalEditorChoice => {
  if (preferences.externalEditor !== "custom") {
    return {
      name: EXTERNAL_EDITOR_NAMES[preferences.externalEditor],
      template: EXTERNAL_EDITOR_TEMPLATES[preferences.externalEditor],
    }
  }
  const custom = preferences.externalEditorUrl?.trim() ?? ""
  return {
    name: "your editor",
    template: isEditorUrlTemplate(custom) ? custom : undefined,
  }
}

const absolutePath = (root: string, filePath: string) => {
  const path = `${trimTrailing(root, "\\/")}/${filePath}`.replaceAll("\\", "/")
  const encoded = path
    .split("/")
    .map((segment) => encodeURIComponent(segment).replace(/%3A/gi, ":"))
    .join("/")
  return encoded.startsWith("/") ? encoded : `/${encoded}`
}

export const editorUrl = (
  template: string,
  root: string,
  filePath: string,
  line?: number,
  column?: number,
): string => {
  let filled = template.replaceAll("{path}", absolutePath(root, filePath))
  if (line === undefined) filled = filled.replaceAll(":{line}", "").replaceAll(":{column}", "")
  if (column === undefined) filled = filled.replaceAll(":{column}", "")
  return filled.replaceAll("{line}", String(line ?? 1)).replaceAll("{column}", String(column ?? 1))
}

export const vscodeUrl = (root: string, filePath: string, line?: number): string =>
  editorUrl(EXTERNAL_EDITOR_TEMPLATES.vscode, root, filePath, line)
