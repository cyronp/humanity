import { WorkflowSwitches } from "@/features/workflow/WorkflowSwitches"
import { SettingsFrame, SettingsPane } from "./SettingsLayout.tsx"

export function WorkflowSettings() {
  return (
    <SettingsFrame
      id="settings-workflow"
      title="Workflow"
      description="Turn on what you need. Turning one off keeps its data."
    >
      <SettingsPane>
        <WorkflowSwitches />
      </SettingsPane>
    </SettingsFrame>
  )
}
