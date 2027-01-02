import { type Autonomy, DEFAULT_AUTONOMY, type PinnedEffort } from "@humanity/contracts"
import { type ReactNode, useId } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { usePinnedDefaults } from "@/features/home/pinnedDefaults"
import { AUTONOMY_OPTIONS } from "@/features/policy/AutonomyPicker"
import { EFFORT_OPTIONS } from "@/features/providers/effort"
import { modKey } from "@/lib/shortcuts"
import { type SendKey, useUiPreferences } from "@/lib/uiPreferences"
import { ThinkingPicture, ToolCallsPicture } from "./DisplayPictures.tsx"
import { ModelDefaultSelect } from "./ModelDefaultSelect.tsx"
import { PermissionPicture } from "./PermissionPicture.tsx"
import { PictureChoice, type PictureOption } from "./PictureChoice.tsx"
import {
  SettingsChoice,
  SettingsFrame,
  SettingsGroup,
  SettingsPane,
  SettingsRow,
  SettingsRows,
} from "./SettingsLayout.tsx"
import { ScheduledThreads } from "./ScheduledThreads.tsx"
import { SwitchSetting } from "./SettingsFields.tsx"
import { useComposerPreferences } from "./composerPreferences.ts"
import { useThreadPreferences } from "./threadPreferences.ts"

const LAST = "last"

const PERMISSIONS = AUTONOMY_OPTIONS.map(
  ({ value, label, description }): PictureOption<Autonomy> => ({
    value,
    label,
    tag: value === DEFAULT_AUTONOMY ? "default" : undefined,
    detail: description,
    picture: <PermissionPicture autonomy={value} />,
  }),
)

type Folding = "folded" | "open"

const foldOptions = (
  picture: (open: boolean) => ReactNode,
): ReadonlyArray<PictureOption<Folding>> => [
  { value: "folded", label: "Folded", picture: picture(false) },
  { value: "open", label: "Open", picture: picture(true) },
]

const THINKING = foldOptions((open) => <ThinkingPicture open={open} />)
const TOOL_CALLS = foldOptions((open) => <ToolCallsPicture open={open} />)

export function ChatSettings() {
  return (
    <SettingsFrame id="settings-chat" title="Chat">
      <SettingsPane>
        <SettingsGroup title="New threads">
          <NewThreadDefaults />
        </SettingsGroup>
        <SettingsGroup title="Threads">
          <ThreadSettings />
        </SettingsGroup>
        <SettingsGroup title="Schedule">
          <ScheduledThreads />
        </SettingsGroup>
        <SettingsGroup title="Composer">
          <ComposerSettings />
        </SettingsGroup>
        <SettingsGroup title="Display">
          <DisplaySettings />
        </SettingsGroup>
      </SettingsPane>
    </SettingsFrame>
  )
}

function NewThreadDefaults() {
  const { pinned, ready, set, error } = usePinnedDefaults()
  const modelId = useId()
  const effortId = useId()
  const autonomyId = useId()

  return (
    <div className="flex flex-col gap-4">
      <SettingsRows>
        <SettingsRow label="Model" labelId={modelId} detail="A project can set its own">
          <ModelDefaultSelect
            value={pinned.model}
            onChange={(model) => void set({ ...pinned, model })}
            noneLabel="The last thread's"
            labelledBy={modelId}
            disabled={!ready}
          />
        </SettingsRow>
        <SettingsRow label="Reasoning effort" labelId={effortId}>
          <Select
            value={pinned.effort ?? LAST}
            onValueChange={(value) =>
              void set({ ...pinned, effort: value === LAST ? null : (value as PinnedEffort) })
            }
            disabled={!ready}
          >
            <SelectTrigger className="w-64" aria-labelledby={effortId}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={LAST}>The last thread's</SelectItem>
              {EFFORT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SettingsRow
          label="Permissions"
          labelId={autonomyId}
          detail="A project can set its own"
          stacked
        >
          <PictureChoice
            labelledBy={autonomyId}
            options={PERMISSIONS}
            value={pinned.autonomy ?? DEFAULT_AUTONOMY}
            onChange={(autonomy) => void set({ ...pinned, autonomy })}
            disabled={!ready}
          />
        </SettingsRow>
      </SettingsRows>
      {error !== undefined && <ErrorNote title="The default was not saved" message={error} />}
    </div>
  )
}

function ThreadSettings() {
  const {
    archivesMerged,
    goesOnAfterRestart,
    splitsWork,
    ready,
    setArchivesMerged,
    setGoesOnAfterRestart,
    setSplitsWork,
    error,
  } = useThreadPreferences()
  return (
    <div className="flex flex-col gap-4">
      <SettingsRows>
        <SwitchSetting
          label="Archive when the pull request merges"
          detail="Only when everything is committed. Pinned threads stay"
          checked={archivesMerged}
          disabled={!ready}
          onCheckedChange={(on) => void setArchivesMerged(on)}
        />
        <SwitchSetting
          label="Go on after a restart"
          detail="Agents pick up what they were doing when Humanity closed"
          checked={goesOnAfterRestart}
          disabled={!ready}
          onCheckedChange={(on) => void setGoesOnAfterRestart(on)}
        />
        <SwitchSetting
          label="Split big tasks between agents"
          detail="In Auto mode, up to 4 at once. Uses more of your plan"
          checked={splitsWork}
          disabled={!ready}
          onCheckedChange={(on) => void setSplitsWork(on)}
        />
      </SettingsRows>
      {error !== undefined && <ErrorNote title="The setting was not saved" message={error} />}
    </div>
  )
}

function ComposerSettings() {
  const [preferences, change] = useUiPreferences()
  const { suggestPrompts, ready, setSuggestPrompts, error } = useComposerPreferences()
  const sendId = useId()
  const mod = modKey()
  const options: ReadonlyArray<{ readonly value: SendKey; readonly label: string }> = [
    { value: "enter", label: "Enter" },
    { value: "mod-enter", label: `${mod}+Enter` },
  ]
  return (
    <div className="flex flex-col gap-4">
      <SettingsRows>
        <SettingsRow
          label="Send with"
          labelId={sendId}
          detail={
            preferences.sendKey === "enter"
              ? "Shift+Enter starts a new line"
              : "Enter starts a new line"
          }
        >
          <SettingsChoice
            labelledBy={sendId}
            options={options}
            value={preferences.sendKey}
            onChange={(sendKey) => change({ sendKey })}
          />
        </SettingsRow>
        <SwitchSetting
          label="Suggest the next message"
          detail="Press Tab to use it. Claude Code only"
          checked={suggestPrompts}
          disabled={!ready}
          onCheckedChange={(on) => void setSuggestPrompts(on)}
        />
      </SettingsRows>
      {error !== undefined && <ErrorNote title="The setting was not saved" message={error} />}
    </div>
  )
}

function DisplaySettings() {
  const [preferences, change] = useUiPreferences()
  const thinkingId = useId()
  const toolsId = useId()
  return (
    <SettingsRows>
      <SettingsRow
        label="Thinking"
        labelId={thinkingId}

        stacked
      >
        <PictureChoice
          labelledBy={thinkingId}
          options={THINKING}
          value={preferences.expandThinking ? "open" : "folded"}
          onChange={(next) => change({ expandThinking: next === "open" })}
        />
      </SettingsRow>
      <SettingsRow
        label="Tool calls"
        labelId={toolsId}

        stacked
      >
        <PictureChoice
          labelledBy={toolsId}
          options={TOOL_CALLS}
          value={preferences.expandToolCalls ? "open" : "folded"}
          onChange={(next) => change({ expandToolCalls: next === "open" })}
        />
      </SettingsRow>
    </SettingsRows>
  )
}
