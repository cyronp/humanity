import { useAtomValue } from "@effect/atom-react"
import { mcpServerIsOn, type Project } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { ErrorNote } from "@/components/ErrorNote"
import { extensionsAtom } from "@/features/extensions/atoms"
import { useProjectSettings } from "./ProjectOptions.tsx"
import { SwitchSetting } from "./SettingsFields.tsx"
import { SettingsGroup, SettingsRows } from "./SettingsLayout.tsx"

/** What the project keeps for a server or a skill: nothing once it is as in Settings again. */
export const withTurned = (
  chosen: Readonly<Record<string, boolean>>,
  { name, enabled }: { readonly name: string; readonly enabled: boolean },
  on: boolean,
): Readonly<Record<string, boolean>> => {
  const { [name]: _, ...rest } = chosen
  return on === enabled ? rest : { ...rest, [name]: on }
}

export function ProjectMcpServers({ project }: { readonly project: Project }) {
  const { change, error } = useProjectSettings(project)
  const extensions = useAtomValue(extensionsAtom(project.id))
  const chosen = project.settings.mcpServers
  const all = AsyncResult.isSuccess(extensions) ? extensions.value.mcpServers : []
  const own = new Set(all.flatMap(({ name, source }) => (source === "humanity" ? [name] : [])))
  const servers = all.filter(
    ({ name, source, enabled }) => source === "humanity" || (enabled && !own.has(name)),
  )
  if (servers.length === 0) return null
  return (
    <SettingsGroup title="MCP servers">
      <SettingsRows>
        {servers.map((server) => (
          <SwitchSetting
            key={server.name}
            label={server.name}
            detail={server.source === "project" ? "From .mcp.json" : undefined}
            checked={mcpServerIsOn(server, chosen)}
            onCheckedChange={(on) => void change({ mcpServers: withTurned(chosen, server, on) })}
          />
        ))}
      </SettingsRows>
      {error !== undefined && <ErrorNote title="The server was not changed" message={error} />}
    </SettingsGroup>
  )
}
