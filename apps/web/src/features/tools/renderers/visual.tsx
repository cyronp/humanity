import {
  HUMANITY_MCP_SERVER,
  isVisualToolName,
  parseMcpToolName,
  VISUAL_NAMES,
  type VisualToolName,
  visualIn,
} from "@humanity/contracts"
import {
  AppWindow,
  ChartNoAxesColumn,
  Columns3,
  Hash,
  ListChecks,
  type LucideIcon,
} from "lucide-react"
import { VisualCard } from "@/features/visuals/VisualCard"
import { stringField } from "../inputs.ts"
import { said, type ToolCallProps, type ToolRenderer } from "../registry.ts"
import { DetailSection, JsonBlock, Line, OutputText } from "./common.tsx"

const toolOf = (toolName: string): VisualToolName | undefined => {
  const parsed = parseMcpToolName(toolName)
  return parsed?.server === HUMANITY_MCP_SERVER && isVisualToolName(parsed.tool)
    ? parsed.tool
    : undefined
}

const ICONS: Readonly<Record<VisualToolName, LucideIcon>> = {
  show_chart: ChartNoAxesColumn,
  show_numbers: Hash,
  show_comparison: Columns3,
  show_timeline: ListChecks,
  show_page: AppWindow,
}

function Icon({ toolName }: ToolCallProps) {
  const Shown = ICONS[toolOf(toolName) ?? "show_chart"]
  return <Shown />
}

function Summary({ toolName, input, state }: ToolCallProps) {
  const name = VISUAL_NAMES[toolOf(toolName) ?? "show_chart"]
  const title = stringField(input, "title")
  return (
    <Line verb={said(state, { doing: "Drawing", done: "Showed", asked: "Tried to show" })}>
      <span className="truncate">{title === undefined ? name : `${name}: ${title}`}</span>
    </Line>
  )
}

function Detail({ toolName, input, call }: ToolCallProps) {
  const visual = visualIn(toolName, input)
  if (visual !== undefined) return <VisualCard visual={visual} />
  return (
    <div className="flex flex-col gap-2">
      <JsonBlock value={input} />
      {call?.output != null && (
        <DetailSection label="Result">
          <OutputText text={call.output.content} error={call.output.isError} />
        </DetailSection>
      )}
    </div>
  )
}

export const visualRenderer: ToolRenderer = {
  name: "Visuals",
  match: (toolName) => toolOf(toolName) !== undefined,
  Icon,
  Summary,
  Detail,
}
