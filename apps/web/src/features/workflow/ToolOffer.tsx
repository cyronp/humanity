import type { WorkflowTool } from "@humanity/contracts"
import type { ReactNode } from "react"

/** Optional tools stay out of sight unless enabled in Settings -> Workflow. */
export function ToolOffer(_props: {
  readonly tool: WorkflowTool
  readonly icon: ReactNode
  readonly action?: string
  readonly onTurnedOn?: () => void
  readonly className?: string
  readonly children: ReactNode
}) {
  return null
}
