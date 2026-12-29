import { InlineError } from "@/components/InlineError"
import { SwitchCard } from "@/features/settings/SettingsFields"
import { SettingsCards, SettingsGroup } from "@/features/settings/SettingsLayout"
import { ToolPreview } from "./ToolPreview.tsx"
import { WORKFLOW_GROUPS } from "./tools.ts"
import { useWorkflowSettings } from "./useWorkflow.ts"

export function WorkflowSwitches() {
  const { workflow, ready, change, error } = useWorkflowSettings()
  return (
    <>
      {error !== undefined && <InlineError>{error}</InlineError>}
      {WORKFLOW_GROUPS.map(({ title, tools }) => (
        <SettingsGroup key={title} title={title}>
          <SettingsCards>
            {tools.map(({ tool, label, detail }) => (
              <SwitchCard
                key={tool}
                label={label}
                detail={detail}
                picture={<ToolPreview tool={tool} />}
                checked={workflow[tool]}
                disabled={!ready}
                onCheckedChange={(on) => void change(tool, on)}
              />
            ))}
          </SettingsCards>
        </SettingsGroup>
      ))}
    </>
  )
}
