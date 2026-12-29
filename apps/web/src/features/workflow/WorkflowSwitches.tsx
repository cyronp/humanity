import { cn } from "cn"
import { useId } from "react"
import { InlineError } from "@/components/InlineError"
import { Switch } from "@/components/ui/switch"
import { SettingsCard, SettingsCards, SettingsGroup } from "@/features/settings/SettingsLayout"
import { ToolPreview } from "./ToolPreview.tsx"
import { WORKFLOW_GROUPS, type WorkflowToolInfo } from "./tools.ts"
import { useWorkflowSettings } from "./useWorkflow.ts"

export function WorkflowSwitches() {
  const { workflow, ready, change, error } = useWorkflowSettings()
  return (
    <>
      {error !== undefined && <InlineError>{error}</InlineError>}
      {WORKFLOW_GROUPS.map(({ title, tools }) => (
        <SettingsGroup key={title} title={title}>
          <SettingsCards>
            {tools.map((info) => (
              <ToolCard
                key={info.tool}
                info={info}
                on={workflow[info.tool]}
                disabled={!ready}
                onChange={(on) => void change(info.tool, on)}
              />
            ))}
          </SettingsCards>
        </SettingsGroup>
      ))}
    </>
  )
}

function ToolCard({
  info: { tool, label, detail },
  on,
  disabled,
  onChange,
}: {
  readonly info: WorkflowToolInfo
  readonly on: boolean
  readonly disabled: boolean
  readonly onChange: (on: boolean) => void
}) {
  const id = useId()
  return (
    <SettingsCard
      label={label}
      className="flex cursor-default flex-col border p-1 transition-colors smooth-16 hover:border-foreground/20"
    >
      <span
        className={cn(
          "block bg-foreground/4 transition-[opacity,filter] smooth-12",
          !on && "opacity-55 grayscale",
        )}
      >
        <ToolPreview tool={tool} />
      </span>
      <span className="flex flex-1 items-start gap-3 px-2.5 pt-2.5 pb-2">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span id={`${id}-label`} className="text-sm leading-5 font-medium">
            {label}
          </span>
          <span id={`${id}-detail`} className="text-2sm text-muted-foreground">
            {detail}
          </span>
        </span>
        <Switch
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-detail`}
          checked={on}
          disabled={disabled}
          onCheckedChange={onChange}
          className="mt-0.5"
        />
      </span>
    </SettingsCard>
  )
}
