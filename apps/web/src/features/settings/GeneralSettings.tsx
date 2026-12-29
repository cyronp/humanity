import { Volume2 } from "lucide-react"
import { useId, useState } from "react"
import {
  notificationPermission,
  playChime,
  requestNotifications,
} from "@/features/notifications/notify"
import {
  FILTER_LABELS,
  LEVEL_FLAGS,
  type NotifyLevel,
  notifyLevelOf,
  UPDATE_FILTERS,
} from "@/features/notifications/triage"
import { Input } from "@/components/ui/input"
import { useColorTheme, useThemeChoice } from "@/lib/theme"
import {
  INTERFACE_SCALES,
  type InterfaceScale,
  type ThreadRows,
  type UiPreferences,
  useUiPreferences,
} from "@/lib/uiPreferences"
import { IconButton } from "@/components/IconButton"
import { useTool } from "@/features/workflow/useWorkflow"
import {
  SettingsChoice,
  SettingsFrame,
  SettingsGroup,
  SettingsPane,
  SettingsRow,
  SettingsRows,
} from "./SettingsLayout.tsx"
import { CodeThemePreview } from "./CodeThemePreview.tsx"
import { ThreadRowsPicture } from "./DisplayPictures.tsx"
import { PictureChoice, type PictureOption } from "./PictureChoice.tsx"
import { ColorThemePicker, ThemePicker } from "./ThemePicker.tsx"
import { SwitchSetting } from "./SettingsFields.tsx"
import { SettingsNote } from "./SettingsResults.tsx"

export function GeneralSettings() {
  return (
    <SettingsFrame id="settings-general" title="General">
      <SettingsPane>
        <SettingsGroup title="Appearance">
          <SettingsRows>
            <AppearanceSettings />
          </SettingsRows>
        </SettingsGroup>
        <SettingsGroup title="Notifications">
          <NotificationSettings />
        </SettingsGroup>
      </SettingsPane>
    </SettingsFrame>
  )
}

const SCALE_OPTIONS = INTERFACE_SCALES.map((scale) => ({
  value: String(scale) as `${InterfaceScale}`,
  label: `${scale}%`,
}))

const THREAD_ROW_OPTIONS: ReadonlyArray<PictureOption<ThreadRows>> = [
  {
    value: "full",
    label: "Default",
    detail: "With each thread's branch, project and what it is doing",
    picture: <ThreadRowsPicture rows="full" />,
  },
  {
    value: "minimal",
    label: "Minimal",
    detail: "One line: state, title and last activity",
    picture: <ThreadRowsPicture rows="minimal" />,
  },
]

function AppearanceSettings() {
  const [choice, choose] = useThemeChoice()
  const [colorThemeId, chooseColorTheme] = useColorTheme()
  const [preferences, change] = useUiPreferences()
  const themeLabel = useId()
  const colorThemeLabel = useId()
  const scaleLabel = useId()
  const rowsLabel = useId()

  return (
    <>
      <SettingsRow label="Color scheme" labelId={themeLabel} stacked>
        <ThemePicker
          labelledBy={themeLabel}
          value={choice}
          colorThemeId={colorThemeId}
          onChange={choose}
        />
      </SettingsRow>
      <SettingsRow
        label="Theme"
        labelId={colorThemeLabel}
        detail="Colors the app, its code and the terminal"
        stacked
      >
        <ColorThemePicker
          labelledBy={colorThemeLabel}
          value={colorThemeId}
          onChange={chooseColorTheme}
        />
        <CodeThemePreview />
      </SettingsRow>
      <SettingsRow
        label="Interface size"
        labelId={scaleLabel}
        detail="The terminal keeps its own font size"
      >
        <SettingsChoice
          labelledBy={scaleLabel}
          options={SCALE_OPTIONS}
          value={String(preferences.interfaceScale) as `${InterfaceScale}`}
          onChange={(value) => change({ interfaceScale: Number(value) as InterfaceScale })}
        />
      </SettingsRow>
      <SettingsRow label="Threads in the sidebar" labelId={rowsLabel} stacked>
        <PictureChoice
          labelledBy={rowsLabel}
          options={THREAD_ROW_OPTIONS}
          value={preferences.threadRows}
          onChange={(threadRows) => change({ threadRows })}
        />
      </SettingsRow>
    </>
  )
}

type NotifyKey = keyof Pick<
  UiPreferences,
  "notifyWaiting" | "notifyFinished" | "notifyFailed" | "notifyChecks"
>

const NOTIFY_ROWS: ReadonlyArray<{
  readonly key: NotifyKey
  readonly label: string
  readonly detail?: string
}> = [
  {
    key: "notifyWaiting",
    label: "When a thread waits for you",
    detail: "A change, a command or a question needs your answer",
  },
  { key: "notifyFinished", label: "When a thread finishes" },
  { key: "notifyFailed", label: "When a thread stops on an error" },
  { key: "notifyChecks", label: "When checks fail on a pull request" },
]

const LEVELS: ReadonlyArray<{ readonly value: NotifyLevel; readonly label: string }> = [
  { value: "off", label: "Nothing" },
  ...UPDATE_FILTERS.map((value) => ({ value, label: FILTER_LABELS[value] })),
]
const CUSTOM_LEVEL = { value: "custom", label: "My own choice" } as const

const describePermission = (permission: ReturnType<typeof notificationPermission>) =>
  permission === "unsupported"
    ? "This browser can't show notifications, so only the sound plays."
    : permission === "denied"
      ? "Notifications are blocked for Humanity. Allow them in your browser's site settings."
      : undefined

function NotificationSettings() {
  const [preferences, change] = useUiPreferences()
  const [permission, setPermission] = useState(notificationPermission)

  const toggle = async (key: NotifyKey, on: boolean) => {
    change({ [key]: on })
    if (on) setPermission(await requestNotifications())
  }

  const levelId = useId()
  const updates = useTool("briefing")
  const level = notifyLevelOf(preferences)
  const chooseLevel = async (next: NotifyLevel) => {
    if (next === "custom") return
    change(LEVEL_FLAGS[next])
    if (next !== "off") setPermission(await requestNotifications())
  }

  const note = describePermission(permission)
  return (
    <div className="flex flex-col gap-1">
      <SettingsNote>
        Only while you look at another app, tab or thread. What happens at the same time comes as
        one notification.
        {updates && " The Updates button in the sidebar lists it all, with these on or off."}
      </SettingsNote>
      <SettingsRows>
        <SettingsRow label="Notify me about" labelId={levelId}>
          <SettingsChoice
            labelledBy={levelId}
            value={level}
            options={level === "custom" ? [...LEVELS, CUSTOM_LEVEL] : LEVELS}
            onChange={(next) => void chooseLevel(next)}
          />
        </SettingsRow>
        {NOTIFY_ROWS.map(({ key, label, detail }) => (
          <SwitchSetting
            key={key}
            label={label}
            detail={detail}
            checked={preferences[key]}
            onCheckedChange={(on) => void toggle(key, on)}
          />
        ))}
        <SwitchSetting
          label="Play a sound"
          checked={preferences.notifySound}
          onCheckedChange={(notifySound) => change({ notifySound })}
          before={
            <IconButton variant="ghost" size="icon-sm" onClick={playChime} label="Play the sound">
              <Volume2 />
            </IconButton>
          }
        />
        <SwitchSetting
          label="Quiet hours"
          detail={`No notification and no sound.${updates ? " Updates still lists what happened." : ""}`}
          checked={preferences.quietHours}
          onCheckedChange={(quietHours) => change({ quietHours })}
          before={
            preferences.quietHours && (
              <span className="flex items-center gap-1.5 text-2sm">
                <Input
                  type="time"
                  required
                  aria-label="Quiet hours start"
                  className="w-32"
                  value={preferences.quietFrom}
                  onChange={(event) =>
                    event.target.value !== "" && change({ quietFrom: event.target.value })
                  }
                />
                to
                <Input
                  type="time"
                  required
                  aria-label="Quiet hours end"
                  className="w-32"
                  value={preferences.quietTo}
                  onChange={(event) =>
                    event.target.value !== "" && change({ quietTo: event.target.value })
                  }
                />
              </span>
            )
          }
        />
      </SettingsRows>
      {note !== undefined && <SettingsNote className="text-warning">{note}</SettingsNote>}
    </div>
  )
}
