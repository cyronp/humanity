import { applyTodoCall, isTodoTool, TODO_WRITE_TOOL } from "@humanity/contracts"
import { ListTodo } from "lucide-react"
import { Checklist } from "@/features/chat/Checklist"
import { Markdown } from "@/features/chat/Markdown"
import { stringField } from "../inputs.ts"
import { said, type ToolRenderer } from "../registry.ts"
import { Line } from "./common.tsx"

const NATIVE_PLAN_TOOL = "ExitPlanMode"

export const todoRenderer: ToolRenderer = {
  name: "Todo",
  match: isTodoTool,
  Icon: () => <ListTodo />,
  Summary: ({ input, state }) => (
    <Line
      verb={said(state, {
        doing: "Updating its plan",
        done: "Updated its plan",
        asked: "Update its plan",
      })}
    >
      <span className="truncate">{stringField(input, "subject") ?? ""}</span>
    </Line>
  ),
  Detail: ({ toolName, input }) => (
    <Checklist
      items={
        toolName === TODO_WRITE_TOOL
          ? applyTodoCall([], { toolName, input, output: null, status: "succeeded" })
          : []
      }
      className="text-2sm"
    />
  ),
}

const planText = (input: unknown): string | undefined => stringField(input, "plan")

export const planRenderer: ToolRenderer = {
  name: "Plan",
  match: (toolName, input) => toolName === NATIVE_PLAN_TOOL && planText(input) !== undefined,
  Icon: () => <ListTodo />,
  Summary: ({ state }) => (
    <Line
      verb={said(state, {
        doing: "Showing its plan",
        done: "Showed its plan",
        asked: "Asked about its plan",
      })}
    />
  ),
  Detail: ({ input }) => <Markdown text={planText(input) ?? ""} />,
}
