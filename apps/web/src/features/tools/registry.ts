import { type TranscriptApproval, isPendingApproval, type ToolCall } from "@humanity/contracts"
import type { FC, ReactNode } from "react"

export type StepState = "waiting" | "running" | "succeeded" | "failed" | "denied" | "stopped"

export const stepStateOf = (
  call: ToolCall | undefined,
  approval: TranscriptApproval | undefined,
  live: boolean,
): StepState => {
  if (call !== undefined && call.status !== "running") return call.status
  if (approval !== undefined && isPendingApproval(approval)) return "waiting"
  return live ? "running" : "stopped"
}

export const isCurrent = (state: StepState): boolean => state === "waiting" || state === "running"

export const said = (
  state: StepState,
  words: { readonly doing: string; readonly done: string; readonly asked: string },
): string => (state === "running" ? words.doing : state === "succeeded" ? words.done : words.asked)

export interface ToolCallProps {
  readonly toolName: string
  readonly input: unknown
  readonly call: ToolCall | undefined
  readonly approval: TranscriptApproval | undefined
  readonly worktreePath: string | undefined
  readonly state: StepState
  readonly nested?: ReactNode
}

export interface ToolRenderer {
  readonly name: string
  readonly match: (toolName: string, input: unknown) => boolean
  readonly Icon: FC<ToolCallProps>
  readonly Summary: FC<ToolCallProps>
  readonly Detail: FC<ToolCallProps>
  readonly hasDetail?: (props: ToolCallProps) => boolean
}

export const findRenderer = (
  renderers: ReadonlyArray<ToolRenderer>,
  toolName: string,
  input: unknown,
): ToolRenderer => {
  const found = renderers.find((renderer) => renderer.match(toolName, input))
  if (found === undefined) throw new Error("The renderer registry needs a catch-all renderer.")
  return found
}
