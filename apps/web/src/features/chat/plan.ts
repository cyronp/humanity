import {
  isTodoTool,
  type Todo,
  type TodoList,
  todoListOf,
  todoNow,
  todoProgress,
  todoStep,
  type ToolCall,
} from "@humanity/contracts"
import { isToolStep, type Step } from "./turns.ts"

const isPlanStep = (step: Step): boolean => isToolStep(step) && isTodoTool(step.toolName)

export const withOnePlanStep = (steps: ReadonlyArray<Step>): ReadonlyArray<Step> => {
  const first = steps.findIndex(isPlanStep)
  return first === -1 ? steps : steps.filter((step, index) => index === first || !isPlanStep(step))
}

const parentOf = (call: ToolCall): string | null => call.parentToolUseId ?? null

export const planOfSteps = (
  steps: ReadonlyArray<Step>,
  toolCalls: Readonly<Record<string, ToolCall>>,
): TodoList | undefined => {
  const last = steps.findLast(isPlanStep)
  const lastCall = last === undefined || !isToolStep(last) ? undefined : toolCalls[last.toolUseId]
  if (lastCall === undefined) return undefined
  const parent = parentOf(lastCall)
  const kept: Array<ToolCall> = []
  for (const call of Object.values(toolCalls)) {
    if (isTodoTool(call.toolName) && parentOf(call) === parent) {
      kept.push({ ...call, parentToolUseId: null })
    }
    if (call.toolUseId === lastCall.toolUseId) break
  }
  return todoListOf(kept) ?? undefined
}

export const planLine = (items: ReadonlyArray<Todo>, live: boolean): string => {
  const progress = todoProgress(items)
  const now = todoNow(progress)
  return live && now !== undefined
    ? `${todoStep(progress)}: ${now}`
    : `${progress.done} of ${progress.total} done`
}
