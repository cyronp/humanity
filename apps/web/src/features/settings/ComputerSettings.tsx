import type { ComputerSettings as Computer } from "@humanity/contracts"
import { useEffect, useState } from "react"
import { desktopComputer } from "@/features/browser/desktop"
import { SettingsGroup, SettingsRows } from "./SettingsLayout.tsx"
import { SwitchSetting } from "./SettingsFields.tsx"

/** What only the desktop app can do, so a browser shows nothing here. */
export function ComputerSettings() {
  const bridge = desktopComputer()
  const [computer, setComputer] = useState<Computer>()
  useEffect(() => {
    void bridge?.settings().then(setComputer)
  }, [bridge])
  if (bridge === undefined || computer === undefined) return null
  return (
    <SettingsGroup title="This computer">
      <SettingsRows>
        <SwitchSetting
          label="Keep awake while agents work"
          detail="The screen can still turn off"
          checked={computer.keepAwake}
          onCheckedChange={(on) => void bridge.setKeepAwake(on).then(setComputer)}
        />
        {computer.openAtLogin !== undefined && (
          <SwitchSetting
            label="Open when I sign in"
            detail="Starts in the tray"
            checked={computer.openAtLogin}
            onCheckedChange={(on) => void bridge.setOpenAtLogin(on).then(setComputer)}
          />
        )}
      </SettingsRows>
    </SettingsGroup>
  )
}
