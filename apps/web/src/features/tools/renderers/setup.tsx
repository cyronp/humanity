import { setupCall } from "@humanity/contracts"
import { Plug, SlidersHorizontal } from "lucide-react"
import { said, type ToolRenderer } from "../registry.ts"
import { DetailSection, Line, OutputText } from "./common.tsx"

export const setupRenderer: ToolRenderer = {
  name: "Setup",
  match: (toolName, input) => setupCall(toolName, input) !== undefined,
  Icon: ({ toolName, input }) =>
    setupCall(toolName, input)?.tool === "mcp_server_update" ? <Plug /> : <SlidersHorizontal />,
  Summary: ({ toolName, input, state }) => {
    const call = setupCall(toolName, input)
    if (call === undefined) return <Line verb={toolName} />
    if (call.tool === "project_update" && call.rows.length === 0) {
      return (
        <Line
          verb={said(state, {
            doing: "Reading the project's settings",
            done: "Read the project's settings",
            asked: "Read the project's settings",
          })}
        />
      )
    }
    return (
      <Line verb={said(state, { doing: call.doing, done: call.done, asked: call.asks })}>
        {call.about !== undefined && <span className="truncate">{call.about}</span>}
      </Line>
    )
  },
  Detail: ({ call }) =>
    call?.output == null ? null : (
      <DetailSection label={call.output.isError ? "Error" : "Result"}>
        <OutputText text={call.output.content} error={call.output.isError} />
      </DetailSection>
    ),
}
