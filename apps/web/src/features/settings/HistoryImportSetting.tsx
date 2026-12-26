import { ErrorNote } from "@/components/ErrorNote"
import { useHistoryImport } from "@/features/onboarding/historyImport"
import { SwitchSetting } from "./SettingsFields.tsx"

export function HistoryImportSetting() {
  const { enabled, ready, setEnabled, error } = useHistoryImport()
  return (
    <SwitchSetting
      label="Import my Claude Code threads"
      detail={
        <>
          Lists them as threads of each project. Claude Code's files are never changed
          {error !== undefined && (
            <span className="mt-2 block">
              <ErrorNote title="The setting was not saved" message={error} />
            </span>
          )}
        </>
      }
      checked={enabled}
      disabled={!ready}
      onCheckedChange={(next) => void setEnabled(next)}
    />
  )
}
