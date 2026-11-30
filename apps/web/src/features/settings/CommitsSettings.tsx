import { useAtomValue } from "@effect/atom-react"
import {
  type ReasoningEffort,
  WRITER_DEFAULT_MODEL,
  type WritingPreferences,
} from "@humanity/contracts"
import { useId } from "react"
import { AsyncView } from "@/components/AsyncView"
import { ErrorNote } from "@/components/ErrorNote"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { DEFAULT_EFFORT, effortOptionsFor } from "@/features/providers/effort"
import { shortModelName } from "@/features/providers/models"
import { useProviderModels } from "@/features/providers/useProviderModels"
import { setWritingPreferencesAtom, writingPreferencesAtom } from "@/features/session/atoms"
import { keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { SwitchSetting } from "./SettingsFields.tsx"
import { SettingsFrame, SettingsPane, SettingsRow, SettingsRows } from "./SettingsLayout.tsx"

const FAST = "fast"

export function CommitsSettings() {
  const result = useAtomValue(writingPreferencesAtom)
  return (
    <SettingsFrame
      id="settings-commits"
      title="Commits"
      description="Drafts of commit messages and pull request descriptions, written for you to edit."
    >
      <SettingsPane>
        <AsyncView result={result} errorTitle="Couldn't load the commit settings">
          {(preferences) => <WritingView preferences={preferences} />}
        </AsyncView>
      </SettingsPane>
    </SettingsFrame>
  )
}

function WritingView({ preferences }: { readonly preferences: WritingPreferences }) {
  const { run: save, error } = useAction(setWritingPreferencesAtom)
  const { models, connected, answered } = useProviderModels()
  const modelId = useId()
  const effortId = useId()
  const claude = models["claude-code"]
  const off = !preferences.enabled

  const change = async (patch: Partial<WritingPreferences>) => {
    await save({
      payload: { writing: { ...preferences, ...patch } },
      reactivityKeys: [keys.preferences],
    })
  }

  const chosen = preferences.model ?? WRITER_DEFAULT_MODEL
  const efforts = claude.find((model) => model.value === chosen)?.efforts
  const effortOptions = effortOptionsFor(efforts)
  const listed = preferences.model === null || claude.some((model) => model.value === chosen)

  return (
    <div className="flex flex-col gap-4">
      <SettingsRows>
        <SwitchSetting
          label="Write commit messages and pull request descriptions"
          detail="A sparkles button in the commit message box, and in a new pull request's title, writes a draft from the changes, for you to edit. It uses your Claude Code, without tools or your settings, and keeps no session."
          checked={preferences.enabled}
          onCheckedChange={(enabled) => void change({ enabled })}
        />
        <SettingsRow
          label="Model"
          labelId={modelId}
          detail="Claude Code's model for the drafts. A fast one is enough for most commits."
        >
          <Select
            value={preferences.model ?? FAST}
            onValueChange={(value) =>
              void change({ model: value === FAST ? null : value, effort: null })
            }
            disabled={off}
          >
            <SelectTrigger className="w-64" aria-labelledby={modelId}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={FAST}>Haiku (fast, recommended)</SelectItem>
              {claude.length > 0 && <SelectSeparator />}
              {claude.map((model) => (
                <SelectItem key={model.value} value={model.value} title={model.description}>
                  {model.value === "default"
                    ? `Your Claude Code default (${shortModelName(model)})`
                    : shortModelName(model)}
                </SelectItem>
              ))}
              {!listed && preferences.model !== null && (
                <SelectItem value={preferences.model} disabled>
                  {preferences.model} (not offered)
                </SelectItem>
              )}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsRow
          label="Reasoning effort"
          labelId={effortId}
          detail="More effort thinks longer before writing, and uses more of your plan."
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
              {effortOptions.map((option) => (
                <SelectItem key={option.value} value={option.value} title={option.description}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </SettingsRows>
      {answered["claude-code"] && !connected["claude-code"] && preferences.enabled && (
        <p className="text-sm text-warning">
          Claude Code is not signed in, so the sparkles button cannot write yet. Sign in under
          Providers.
        </p>
      )}
      {error !== undefined && (
        <ErrorNote title="Couldn't save the commit settings" message={error} />
      )}
    </div>
  )
}
