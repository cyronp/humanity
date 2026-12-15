import { useAtomValue } from "@effect/atom-react"
import { DEFAULT_EDITOR_PREFERENCES } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { useMemo } from "react"
import { externalEditorOf, type ExternalEditorChoice } from "@/lib/editor"
import { editorPreferencesAtom } from "./atoms.ts"

export const useExternalEditor = (): ExternalEditorChoice & { readonly vscode: boolean } => {
  const stored = useAtomValue(editorPreferencesAtom)
  const preferences = AsyncResult.isSuccess(stored) ? stored.value : DEFAULT_EDITOR_PREFERENCES
  const { externalEditor, externalEditorUrl } = preferences
  return useMemo(
    () => ({
      ...externalEditorOf({ externalEditor, externalEditorUrl }),
      vscode: externalEditor === "vscode",
    }),
    [externalEditor, externalEditorUrl],
  )
}
