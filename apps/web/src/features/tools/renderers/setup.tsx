import { type SetupToolName, setupCall } from "@humanity/contracts"
import {
  CalendarClock,
  FolderGit2,
  KeyRound,
  type LucideIcon,
  Palette,
  Plug,
  Settings,
  SlidersHorizontal,
} from "lucide-react"
import { said, type ToolRenderer } from "../registry.ts"
import { DetailSection, Line, OutputText } from "./common.tsx"

const ICONS: Readonly<Record<SetupToolName, LucideIcon>> = {
  project_update: SlidersHorizontal,
  mcp_server_update: Plug,
  settings_update: Settings,
  theme_set: Palette,
  schedule_task: CalendarClock,
  worktree_handoff: FolderGit2,
  request_secret: KeyRound,
}

export const setupRenderer: ToolRenderer = {
  name: "Setup",
  match: (toolName, input) => setupCall(toolName, input) !== undefined,
  Icon: ({ toolName, input }) => {
    const Shown = ICONS[setupCall(toolName, input)?.tool ?? "project_update"]
    return <Shown />
  },
  Summary: ({ toolName, input, state }) => {
    const call = setupCall(toolName, input)
    if (call === undefined) return <Line verb={toolName} />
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
