import { useAtomValue } from "@effect/atom-react"
import {
  HUMANITY_BASE_TOKENS,
  HUMANITY_TOKENS_PER_SKILL,
  HUMANITY_TOOL_TOKENS,
  HUMANITY_TOOLS_ON_DEMAND,
  type ToolsPreferences,
} from "@humanity/contracts"
import { AsyncView } from "@/components/AsyncView"
import { ErrorNote } from "@/components/ErrorNote"
import { HumanityClient, keys } from "@/lib/rpc"
import { AgentToolPicture } from "./AgentToolPicture.tsx"
import { SettingsCards, SettingsFrame, SettingsGroup, SettingsPane } from "./SettingsLayout.tsx"
import { SwitchCard } from "./SettingsFields.tsx"
import { useAction } from "@/lib/useAction"
import { SettingsNote } from "./SettingsResults.tsx"

const toolsPreferencesAtom = HumanityClient.query("Preferences.getTools", undefined, {
  reactivityKeys: [keys.preferences],
})

const setToolsPreferencesAtom = HumanityClient.mutation("Preferences.setTools")

const TOOL_KEYS = Object.keys(HUMANITY_TOOL_TOKENS) as ReadonlyArray<keyof ToolsPreferences>

const MOST_TOKENS = Math.max(...Object.values(HUMANITY_TOOL_TOKENS))

const TOOLS: ReadonlyArray<{
  readonly tool: keyof ToolsPreferences
  readonly label: string
  readonly detail: string
}> = [
  {
    tool: "terminals",
    label: "Terminals",
    detail: "Reads and types in the terminals under the chat",
  },
  {
    tool: "preview",
    label: "Browser preview tools",
    detail: "Opens local pages and checks them, fully in the desktop app",
  },
  {
    tool: "checks",
    label: "Project checks and secret scan",
    detail: "Runs the project's checks and scans changes for secrets",
  },
  {
    tool: "forge",
    label: "Pull requests, issues and CI",
    detail: "Opens, reviews and merges when you ask, and reads CI logs",
  },
  {
    tool: "visuals",
    label: "Visuals in the chat",
    detail: "Draws charts, comparisons, timelines and pages in its reply",
  },
  {
    tool: "review",
    label: "Comments on the changes",
    detail: "Comments on lines of the diff when you ask for a review",
  },
  {
    tool: "openThread",
    label: "Threads",
    detail: "Opens, finds, reads and organizes threads when you ask",
  },
  {
    tool: "setup",
    label: "Settings, schedules and secrets",
    detail: "Changes settings, MCP servers and the theme, schedules threads and asks for keys",
  },
  {
    tool: "skills",
    label: "Skills from your other agents",
    detail: "Offers each agent the skills it doesn't load itself",
  },
]

/** The room a tool takes, as a bar next to the largest one's. */
function ToolRoom({ tool }: { readonly tool: keyof ToolsPreferences }) {
  const tokens = HUMANITY_TOOL_TOKENS[tool]
  return (
    <span className="flex items-center gap-2 text-xs tabular-nums">
      <span aria-hidden className="block h-1 w-14 shrink-0 rounded-full bg-foreground/10">
        <span
          className="block h-full rounded-full bg-primary/60"
          style={{ width: `${(tokens / MOST_TOKENS) * 100}%` }}
        />
      </span>
      {tokens.toLocaleString()} tokens{HUMANITY_TOOLS_ON_DEMAND.includes(tool) && " when used"}
      {tool === "skills" && `, ${HUMANITY_TOKENS_PER_SKILL} per skill`}
    </span>
  )
}

export function ToolsSettings() {
  const result = useAtomValue(toolsPreferencesAtom)
  return (
    <SettingsFrame id="settings-tools" title="Tools">
      <SettingsPane>
        <AsyncView result={result} errorTitle="Couldn't load the tool settings">
          {(preferences) => <ToolsView preferences={preferences} />}
        </AsyncView>
      </SettingsPane>
    </SettingsFrame>
  )
}

function ToolsView({ preferences }: { readonly preferences: ToolsPreferences }) {
  const { run: save, error } = useAction(setToolsPreferencesAtom)

  const on = TOOL_KEYS.filter((tool) => preferences[tool])
  const total = on
    .filter((tool) => !HUMANITY_TOOLS_ON_DEMAND.includes(tool))
    .reduce((sum, tool) => sum + HUMANITY_TOOL_TOKENS[tool], HUMANITY_BASE_TOKENS)

  const change = async (patch: Partial<ToolsPreferences>) => {
    await save({
      payload: { tools: { ...preferences, ...patch } },
      reactivityKeys: [keys.preferences],
    })
  }

  return (
    <SettingsGroup>
      <SettingsNote>
        {on.length === 0
          ? "With every tool off, threads get no Humanity tools."
          : `About ${total.toLocaleString()} tokens in each new thread${preferences.skills ? `, plus ${HUMANITY_TOKENS_PER_SKILL} per skill` : ""}.`}
      </SettingsNote>
      {error !== undefined && <ErrorNote title="Couldn't save the tool settings" message={error} />}
      <SettingsCards>
        {TOOLS.map(({ tool, label, detail }) => (
          <SwitchCard
            key={tool}
            label={label}
            detail={detail}
            note={<ToolRoom tool={tool} />}
            picture={<AgentToolPicture tool={tool} />}
            checked={preferences[tool]}
            onCheckedChange={(on) => void change({ [tool]: on })}
          />
        ))}
      </SettingsCards>
    </SettingsGroup>
  )
}
