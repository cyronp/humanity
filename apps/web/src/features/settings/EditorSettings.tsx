import { useAtomSet, useAtomValue } from "@effect/atom-react"
import {
  DEFAULT_EDITOR_PREFERENCES,
  EDITOR_AUTO_SAVE_DELAYS,
  EDITOR_FONT_SIZES,
  EDITOR_TAB_SIZES,
  type EditorAutoSave,
  type EditorPreferences,
  EXTERNAL_EDITOR_NAMES,
  ExternalEditor,
  isEditorUrlTemplate,
} from "@humanity/contracts"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { AsyncResult } from "effect/reactivity"
import { useId } from "react"
import { CommitInput } from "@/components/CommitInput"
import { editorPreferencesAtom, setEditorPreferencesAtom } from "@/features/files/atoms"
import { keys } from "@/lib/rpc"
import {
  SettingsChoice,
  SettingsFrame,
  SettingsGroup,
  SettingsPane,
  SettingsRow,
  SettingsRows,
} from "./SettingsLayout.tsx"
import { FontFamilySetting, NumberSetting, SwitchSetting } from "./SettingsFields.tsx"
import { EditorPreview } from "./TextPreviews.tsx"

const AUTO_SAVE: ReadonlyArray<{ readonly value: EditorAutoSave; readonly label: string }> = [
  { value: "off", label: "Off" },
  { value: "afterDelay", label: "After a delay" },
  { value: "onFocusChange", label: "When focus leaves" },
]

const AUTO_SAVE_DETAIL: Readonly<Record<EditorAutoSave, string>> = {
  off: "Save with Ctrl+S or the Save button",
  afterDelay: "Once you stop typing for the delay below",
  onFocusChange: "When you click outside the editor, switch tabs or leave the window",
}

type Toggle = keyof Pick<
  EditorPreferences,
  "insertSpaces" | "detectIndentation" | "wordWrap" | "lineNumbers" | "fileIcons"
>

const TOGGLES: Readonly<
  Record<
    "text" | "indentation" | "files",
    ReadonlyArray<{ key: Toggle; label: string; detail?: string }>
  >
> = {
  text: [
    { key: "wordWrap", label: "Word wrap" },
    { key: "lineNumbers", label: "Line numbers" },
  ],
  indentation: [
    {
      key: "detectIndentation",
      label: "Detect indentation",
      detail: "Follows what a file already uses first",
    },
    { key: "insertSpaces", label: "Indent with spaces" },
  ],
  files: [
    {
      key: "fileIcons",
      label: "File icons",
      detail: "In the file tree and the tabs",
    },
  ],
}

export function EditorSettings() {
  const result = useAtomValue(editorPreferencesAtom)
  const preferences = AsyncResult.isSuccess(result) ? result.value : DEFAULT_EDITOR_PREFERENCES
  const save = useAtomSet(setEditorPreferencesAtom, { mode: "promiseExit" })
  const change = (patch: Partial<EditorPreferences>) =>
    void save({
      payload: { editor: { ...preferences, ...patch } },
      reactivityKeys: [keys.preferences],
    })
  const autoSaveId = useId()

  const toggleRow = ({ key, label, detail }: { key: Toggle; label: string; detail?: string }) => (
    <SwitchSetting
      key={key}
      label={label}
      detail={detail}
      checked={preferences[key]}
      onCheckedChange={(on) => change({ [key]: on })}
    />
  )

  return (
    <SettingsFrame id="settings-editor" title="Editor">
      <SettingsPane>
        <SettingsGroup title="Text">
          <EditorPreview preferences={preferences} />
          <SettingsRows>
            <FontFamilySetting
              detail="Empty uses the app's monospace font"
              value={preferences.fontFamily}
              onChange={(fontFamily) => change({ fontFamily })}
            />
            <NumberSetting
              label="Font size"
              detail={`In pixels, ${EDITOR_FONT_SIZES.min} to ${EDITOR_FONT_SIZES.max}`}
              value={preferences.fontSize}
              bounds={EDITOR_FONT_SIZES}
              onChange={(fontSize) => change({ fontSize })}
            />
            {TOGGLES.text.map(toggleRow)}
          </SettingsRows>
        </SettingsGroup>
        <SettingsGroup title="Indentation">
          <SettingsRows>
            {TOGGLES.indentation.map(toggleRow)}
            <NumberSetting
              label="Tab size"
              detail={`In columns, ${EDITOR_TAB_SIZES.min} to ${EDITOR_TAB_SIZES.max}`}
              value={preferences.tabSize}
              bounds={EDITOR_TAB_SIZES}
              onChange={(tabSize) => change({ tabSize })}
            />
          </SettingsRows>
        </SettingsGroup>
        <SettingsGroup title="Saving">
          <SettingsRows>
            <SettingsRow
              label="Auto save"
              labelId={autoSaveId}
              detail={AUTO_SAVE_DETAIL[preferences.autoSave]}
            >
              <SettingsChoice
                labelledBy={autoSaveId}
                options={AUTO_SAVE}
                value={preferences.autoSave}
                onChange={(autoSave) => change({ autoSave })}
              />
            </SettingsRow>
            {preferences.autoSave === "afterDelay" && (
              <NumberSetting
                label="Auto save delay"
                detail={`In milliseconds, ${EDITOR_AUTO_SAVE_DELAYS.min} to ${EDITOR_AUTO_SAVE_DELAYS.max.toLocaleString()}`}
                value={preferences.autoSaveDelay}
                bounds={EDITOR_AUTO_SAVE_DELAYS}
                step={100}
                onChange={(autoSaveDelay) => change({ autoSaveDelay })}
              />
            )}
          </SettingsRows>
        </SettingsGroup>
        <SettingsGroup title="Files">
          <SettingsRows>{TOGGLES.files.map(toggleRow)}</SettingsRows>
        </SettingsGroup>
        <SettingsGroup title="External editor">
          <SettingsRows>
            <ExternalEditorSetting preferences={preferences} change={change} />
          </SettingsRows>
        </SettingsGroup>
      </SettingsPane>
    </SettingsFrame>
  )
}

const TEMPLATE_HINT = "myeditor://open?file={path}&line={line}&column={column}"

function ExternalEditorSetting({
  preferences,
  change,
}: {
  readonly preferences: EditorPreferences
  readonly change: (patch: Partial<EditorPreferences>) => void
}) {
  const labelId = useId()
  const urlId = useId()
  const custom = preferences.externalEditorUrl ?? ""
  const valid = custom === "" || isEditorUrlTemplate(custom)
  return (
    <>
      <SettingsRow
        label="Open files in"
        labelId={labelId}
        detail="Used by the editor buttons of diffs"
      >
        <Select
          value={preferences.externalEditor}
          onValueChange={(next) => change({ externalEditor: next as ExternalEditor })}
        >
          <SelectTrigger className="w-56" aria-labelledby={labelId}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ExternalEditor.literals.map((editor) => (
              <SelectItem key={editor} value={editor}>
                {EXTERNAL_EDITOR_NAMES[editor]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsRow>
      {preferences.externalEditor === "custom" && (
        <SettingsRow
          label="Editor URL"
          labelId={urlId}
          detail={
            valid
              ? `Your editor's URL, with {path}, {line} and {column}, such as ${TEMPLATE_HINT}.`
              : "Not a URL Humanity opens: it needs a scheme of its own and {path}."
          }
        >
          <CommitInput
            aria-labelledby={urlId}
            aria-invalid={!valid}
            className="w-72 font-mono text-xs"
            placeholder={TEMPLATE_HINT}
            value={custom}
            onCommit={(next) => {
              if (next !== custom) change({ externalEditorUrl: next === "" ? null : next })
            }}
          />
        </SettingsRow>
      )}
    </>
  )
}
