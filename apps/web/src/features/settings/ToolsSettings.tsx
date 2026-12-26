import { useAtomValue } from "@effect/atom-react"
import {
  HUMANITY_TOKENS_PER_SKILL,
  HUMANITY_TOOL_TOKENS,
  type ToolsPreferences,
} from "@humanity/contracts"
import type { ReactNode } from "react"
import { AsyncView } from "@/components/AsyncView"
import { ErrorNote } from "@/components/ErrorNote"
import { HumanityClient, keys } from "@/lib/rpc"
import { SettingsFrame, SettingsPane, SettingsRows } from "./SettingsLayout.tsx"
import { SwitchSetting } from "./SettingsFields.tsx"
import { useAction } from "@/lib/useAction"
import { SettingsNote } from "./SettingsResults.tsx"

const toolsPreferencesAtom = HumanityClient.query("Preferences.getTools", undefined, {
  reactivityKeys: [keys.preferences],
})

const setToolsPreferencesAtom = HumanityClient.mutation("Preferences.setTools")

const TOOL_KEYS = Object.keys(HUMANITY_TOOL_TOKENS) as ReadonlyArray<keyof ToolsPreferences>

function ToolDetail({
  tool,
  children,
}: {
  readonly tool: keyof ToolsPreferences
  readonly children: ReactNode
}) {
  return (
    <>
      {children} ·{" "}
      <span className="whitespace-nowrap tabular-nums">
        {HUMANITY_TOOL_TOKENS[tool].toLocaleString()} tokens
        {tool === "skills" && `, ${HUMANITY_TOKENS_PER_SKILL} per skill`}
      </span>
    </>
  )
}

export function ToolsSettings() {
  const result = useAtomValue(toolsPreferencesAtom)
  return (
    <SettingsFrame
      id="settings-tools"
      title="Tools"
      description="Each tool takes up room in the agent's context. Changes apply to new threads."
    >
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

  const total = TOOL_KEYS.filter((tool) => preferences[tool]).reduce(
    (sum, tool) => sum + HUMANITY_TOOL_TOKENS[tool],
    0,
  )

  const change = async (patch: Partial<ToolsPreferences>) => {
    await save({
      payload: { tools: { ...preferences, ...patch } },
      reactivityKeys: [keys.preferences],
    })
  }

  return (
    <div className="flex flex-col gap-3">
      <SettingsRows>
        <SwitchSetting
          label="Terminals"
          detail={
            <ToolDetail tool="terminals">
              Reads and types in the terminals under the chat
            </ToolDetail>
          }
          checked={preferences.terminals}
          onCheckedChange={(terminals) => void change({ terminals })}
        />
        <SwitchSetting
          label="Browser preview tools"
          detail={
            <ToolDetail tool="preview">
              Opens local pages and checks them, fully in the desktop app
            </ToolDetail>
          }
          checked={preferences.preview}
          onCheckedChange={(preview) => void change({ preview })}
        />
        <SwitchSetting
          label="Project checks and secret scan"
          detail={
            <ToolDetail tool="checks">
              Runs the project's checks and scans changes for secrets
            </ToolDetail>
          }
          checked={preferences.checks}
          onCheckedChange={(checks) => void change({ checks })}
        />
        <SwitchSetting
          label="Pull request and CI tools"
          detail={
            <ToolDetail tool="forge">Reads reviews and failed CI checks, never writes</ToolDetail>
          }
          checked={preferences.forge}
          onCheckedChange={(forge) => void change({ forge })}
        />
        <SwitchSetting
          label="Visuals in the chat"
          detail={
            <ToolDetail tool="visuals">
              Draws charts, comparisons and timelines in its reply
            </ToolDetail>
          }
          checked={preferences.visuals}
          onCheckedChange={(visuals) => void change({ visuals })}
        />
        <SwitchSetting
          label="Comments on the changes"
          detail={
            <ToolDetail tool="review">
              Comments on lines of the diff when you ask for a review
            </ToolDetail>
          }
          checked={preferences.review}
          onCheckedChange={(review) => void change({ review })}
        />
        <SwitchSetting
          label="Open new threads"
          detail={
            <ToolDetail tool="openThread">
              Starts another thread in the project when you ask
            </ToolDetail>
          }
          checked={preferences.openThread}
          onCheckedChange={(openThread) => void change({ openThread })}
        />
        <SwitchSetting
          label="Skills from your other agents"
          detail={
            <ToolDetail tool="skills">
              Offers each agent the skills it doesn't load itself
            </ToolDetail>
          }
          checked={preferences.skills}
          onCheckedChange={(skills) => void change({ skills })}
        />
      </SettingsRows>
      <SettingsNote>
        {total === 0
          ? "With every tool off, threads get no Humanity tools at all."
          : `Together, about ${total.toLocaleString()} tokens per thread${preferences.skills ? `, plus ${HUMANITY_TOKENS_PER_SKILL} per skill` : ""}.`}
      </SettingsNote>
      {error !== undefined && <ErrorNote title="Couldn't save the tool settings" message={error} />}
    </div>
  )
}
