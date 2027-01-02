import { useAtomValue } from "@effect/atom-react"
import { type Project, skillIsOn } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { ErrorNote } from "@/components/ErrorNote"
import { extensionsAtom } from "@/features/extensions/atoms"
import { withTurned } from "./ProjectMcpServers.tsx"
import { useProjectSettings } from "./ProjectOptions.tsx"
import { SwitchSetting } from "./SettingsFields.tsx"
import { SettingsGroup, SettingsRows } from "./SettingsLayout.tsx"

export function ProjectSkills({ project }: { readonly project: Project }) {
  const { change, error } = useProjectSettings(project)
  const extensions = useAtomValue(extensionsAtom(project.id))
  const chosen = project.settings.skills
  const all = AsyncResult.isSuccess(extensions) ? extensions.value.skills : []
  // A skill is turned by its name, wherever it was found.
  const skills = [...new Map(all.toReversed().map((skill) => [skill.name, skill])).values()].sort(
    (a, b) => a.name.localeCompare(b.name),
  )
  if (skills.length === 0) return null
  return (
    <SettingsGroup title="Skills">
      <SettingsRows>
        {skills.map((skill) => (
          <SwitchSetting
            key={skill.name}
            label={skill.name}
            detail={skill.source === "project" ? `From ${skill.location}` : undefined}
            checked={skillIsOn(skill, chosen)}
            onCheckedChange={(on) => void change({ skills: withTurned(chosen, skill, on) })}
          />
        ))}
      </SettingsRows>
      {error !== undefined && <ErrorNote title="The skill was not changed" message={error} />}
    </SettingsGroup>
  )
}
