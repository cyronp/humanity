import { applyTodoCall, isTodoTool, planIn, TODO_WRITE_TOOL } from "@humanity/contracts"
import { ListTodo } from "lucide-react"
import { Checklist } from "@/features/chat/Checklist"
import { Markdown } from "@/features/chat/Markdown"
import { PLAN_ICON as PlanIcon } from "@/features/policy/AutonomyPicker"
import { stringField } from "../inputs.ts"
import { said, type ToolRenderer } from "../registry.ts"
import { DetailSection, Line, OutputText } from "./common.tsx"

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

export const planRenderer: ToolRenderer = {
  name: "Plan",
  match: (toolName, input) => planIn(toolName, input) !== undefined,
  Icon: () => <PlanIcon />,
  Summary: ({ toolName, input, state }) => (
    <Line
      verb={said(state, {
        doing: "Proposing a plan",
        done: "Proposed a plan",
        asked: "Proposed a plan",
      })}
    >
      <span className="truncate">{planIn(toolName, input)?.title ?? ""}</span>
    </Line>
  ),
  Detail: ({ toolName, input, call }) => {
    const plan = planIn(toolName, input)
    const output = call?.output
    return (
      <div className="flex flex-col gap-3">
        {plan !== undefined && <Markdown text={plan.body} />}
        {output != null && (
          <DetailSection label="Answer">
            <OutputText text={output.content} />
          </DetailSection>
        )}
      </div>
    )
  },
}
