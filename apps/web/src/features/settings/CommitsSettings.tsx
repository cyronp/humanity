import { useAtomValue } from "@effect/atom-react"
import type { ReasoningEffort, WritingPreferences } from "@humanity/contracts"
import { useId } from "react"
import { AsyncView } from "@/components/AsyncView"
import { ErrorNote } from "@/components/ErrorNote"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { DEFAULT_EFFORT, effortOptionsFor } from "@/features/providers/effort"
import { DEFAULT_MODEL } from "@/features/providers/models"
import { useProviderModels } from "@/features/providers/useProviderModels"
import { setWritingPreferencesAtom, writingPreferencesAtom } from "@/features/session/atoms"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { ModelDefaultSelect } from "./ModelDefaultSelect.tsx"
import { SwitchSetting } from "./SettingsFields.tsx"
import { SettingsFrame, SettingsPane, SettingsRow, SettingsRows } from "./SettingsLayout.tsx"

export function CommitsSettings() {
  const result = useAtomValue(writingPreferencesAtom)
  return (
    <SettingsFrame
      id="settings-commits"
      title="Commits"
      description="Use AI to write commit messages and pull request descriptions for you."
    >
      <SettingsPane>
        <AsyncView result={result} errorTitle="Couldn't load the commit settings">
          {(preferences) => <CommitsView preferences={preferences} />}
        </AsyncView>
      </SettingsPane>
    </SettingsFrame>
  )
}

function CommitsView({ preferences }: { readonly preferences: WritingPreferences }) {
  const { run: save, error } = useAction(setWritingPreferencesAtom)
  const { models } = useProviderModels()
  const modelId = useId()
  const effortId = useId()
  const off = !preferences.enabled

  const change = async (patch: Partial<WritingPreferences>) => {
    await save({
      payload: { writing: { ...preferences, ...patch } },
      reactivityKeys: [keys.preferences],
    })
  }

  const chosen = preferences.model
  const efforts =
    chosen === null
      ? undefined
      : models[chosen.provider].find((model) => model.value === (chosen.model ?? DEFAULT_MODEL))
          ?.efforts

  return (
    <div className="flex flex-col gap-4">
      <SettingsRows>
        <SwitchSetting
          label="Generate with AI"
          detail="Adds a sparkles button to the commit message box and to a new pull request's title. One click writes a draft from your changes, ready for you to edit."
          checked={preferences.enabled}
          onCheckedChange={(enabled) => void change({ enabled })}
        />
        <SettingsRow
          label="Model"
          labelId={modelId}
          detail="The model that writes the drafts. It reads your repository to understand the changes, but can't change anything."
        >
          <ModelDefaultSelect
            value={preferences.model}
            onChange={(model) => void change({ model, effort: null })}
            noneLabel="Same as the thread"
            labelledBy={modelId}
            disabled={off}
          />
        </SettingsRow>
        <SettingsRow
          label="Reasoning effort"
          labelId={effortId}
          detail="How long the model thinks before writing. Higher takes longer and uses more of your plan."
        >
          <Select
            value={preferences.effort ?? DEFAULT_EFFORT}
            onValueChange={(value) =>
              void change({
                effort: value === DEFAULT_EFFORT ? null : (value as ReasoningEffort),
              })
            }
            disabled={off}
          >
            <SelectTrigger className="w-64" aria-labelledby={effortId}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {effortOptionsFor(efforts).map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.value === DEFAULT_EFFORT && chosen === null
                    ? "Same as the thread"
                    : option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsRows>
      {error !== undefined && (
        <ErrorNote title="Couldn't save the commit settings" message={error} />
      )}
    </div>
  )
}
