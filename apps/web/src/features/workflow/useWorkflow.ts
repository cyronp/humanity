import { useAtomValue } from "@effect/atom-react"
import {
  DEFAULT_WORKFLOW_PREFERENCES,
  type WorkflowPreferences,
  type WorkflowTool,
} from "@humanity/contracts"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { useMemo, useState } from "react"
import type { SettingsSection } from "@/features/settings/settings"
import { HumanityClient, keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { declineOffer, useDeclined } from "./offers.ts"

const workflowAtom = HumanityClient.query("Preferences.getWorkflow", undefined, {
  reactivityKeys: [keys.preferences],
})
const setWorkflowAtom = HumanityClient.mutation("Preferences.setWorkflow")

/** Whether the human wants this tool. Off until the answer is in, so nothing shows only to go. */
export const useTool = (tool: WorkflowTool): boolean => {
  const result = useAtomValue(workflowAtom)
  if (AsyncResult.isSuccess(result)) return result.value[tool]
  return AsyncResult.isFailure(result) && DEFAULT_WORKFLOW_PREFERENCES[tool]
}

/** The settings pages that belong to a tool that is off. */
export const hiddenSections = (
  on: Pick<WorkflowPreferences, "memory" | "outcomes" | "library">,
): ReadonlySet<SettingsSection> =>
  new Set([
    ...(["memory", "outcomes"] as const).filter((section) => !on[section]),
    ...(on.library ? [] : (["templates"] as const)),
  ])

export const useHiddenSections = (): ReadonlySet<SettingsSection> => {
  const memory = useTool("memory")
  const outcomes = useTool("outcomes")
  const library = useTool("library")
  return useMemo(() => hiddenSections({ memory, outcomes, library }), [memory, outcomes, library])
}

export const useWorkflowSettings = () => {
  const result = useAtomValue(workflowAtom)
  const { run, pending, error } = useAction(setWorkflowAtom)
  const [changed, setChanged] = useState<Partial<WorkflowPreferences>>({})
  const ready = AsyncResult.isSuccess(result)
  const workflow = { ...(ready ? result.value : DEFAULT_WORKFLOW_PREFERENCES), ...changed }

  // Kept here too, so a second switch never saves over the first one.
  const change = async (tool: WorkflowTool, on: boolean) => {
    const next = { ...workflow, [tool]: on }
    if (!on) declineOffer(tool)
    setChanged((current) => ({ ...current, [tool]: on }))
    const exit = await run({
      payload: { workflow: next },
      reactivityKeys: [keys.preferences],
    })
    if (Exit.isFailure(exit)) setChanged({})
    return Exit.isSuccess(exit)
  }

  return { workflow, ready, change, pending, error }
}

/** A tool that is off and that nobody refused, with what turns it on. */
export const useToolOffer = (tool: WorkflowTool) => {
  const { workflow, ready, change, pending, error } = useWorkflowSettings()
  const declined = useDeclined(tool)
  return {
    offered: ready && !workflow[tool] && !declined,
    turnOn: () => change(tool, true),
    decline: () => declineOffer(tool),
    pending,
    error,
  }
}
