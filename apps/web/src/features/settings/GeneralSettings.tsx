import { Volume2 } from "lucide-react"
import { useId, useState } from "react"
import {
  notificationPermission,
  playChime,
  requestNotifications,
} from "@/features/notifications/notify"
import { useColorTheme, useThemeChoice } from "@/lib/theme"
import {
  INTERFACE_SCALES,
  type InterfaceScale,
  type ThreadRows,
  type UiPreferences,
  useUiPreferences,
} from "@/lib/uiPreferences"
import { IconButton } from "@/components/IconButton"
import {
  SettingsChoice,
  SettingsFrame,
  SettingsGroup,
  SettingsPane,
  SettingsRow,
  SettingsRows,
} from "./SettingsLayout.tsx"
import { CodeThemePreview } from "./CodeThemePreview.tsx"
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

const THREAD_ROW_OPTIONS: ReadonlyArray<{ readonly value: ThreadRows; readonly label: string }> = [
  { value: "full", label: "Default" },
  { value: "minimal", label: "Minimal" },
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
      <SettingsRow
        label="Threads in the sidebar"
        labelId={rowsLabel}
        detail={
          preferences.threadRows === "minimal"
            ? "One line: state, title and last activity"
            : "With each thread's branch, project and what it is doing"
        }
      >
        <SettingsChoice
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

  const note = describePermission(permission)
  return (
    <div className="flex flex-col gap-1">
      <SettingsNote>Only while you look at another app, tab or thread.</SettingsNote>
      <SettingsRows>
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
      </SettingsRows>
      {note !== undefined && <SettingsNote className="text-warning">{note}</SettingsNote>}
    </div>
  )
}
