import { WorkflowSwitches } from "@/features/workflow/WorkflowSwitches"
import { SettingsFrame, SettingsPane } from "./SettingsLayout.tsx"

export function WorkflowSettings() {
  return (
    <SettingsFrame
      id="settings-workflow"
      title="Workflow"
      description="Optional tools. One that is off is hidden and does nothing. What you saved in it stays for when you turn it back on."
    >
      <SettingsPane>
        <WorkflowSwitches />
      </SettingsPane>
    </SettingsFrame>
  )
}
