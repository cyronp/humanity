import { InlineError } from "@/components/InlineError"
import { SwitchSetting } from "@/features/settings/SettingsFields"
import { SettingsGroup } from "@/features/settings/SettingsLayout"
import { WORKFLOW_GROUPS } from "./tools.ts"
import { useWorkflowSettings } from "./useWorkflow.ts"

export function WorkflowSwitches() {
  const { workflow, ready, change, error } = useWorkflowSettings()
  return (
    <>
      {error !== undefined && <InlineError>{error}</InlineError>}
      {WORKFLOW_GROUPS.map(({ title, tools }) => (
        <SettingsGroup key={title} title={title}>
          {tools.map(({ tool, label, detail }) => (
            <SwitchSetting
              key={tool}
              label={label}
              detail={detail}
              checked={workflow[tool]}
              disabled={!ready}
              onCheckedChange={(on) => void change(tool, on)}
            />
          ))}
        </SettingsGroup>
      ))}
    </>
  )
}
