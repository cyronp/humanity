import { useAtomSet } from "@effect/atom-react"
import type { EnvVariable, Project } from "@humanity/contracts"
import { Exit } from "effect"
import { useEffect, useState } from "react"
import { ErrorNote } from "@/components/ErrorNote"
import { Spinner } from "@/components/ui/spinner"
import { VariablesEditor } from "@/components/VariablesEditor"
import { projectEnvironmentAtom, setProjectEnvironmentAtom } from "@/features/projects/atoms"
import { describeCause, failureMessage } from "@/lib/errors"
import { SettingsGroup, SettingsRows } from "./SettingsLayout.tsx"
import { SettingsNote } from "./SettingsResults.tsx"

type Loaded =
  | { readonly projectId: string; readonly variables: ReadonlyArray<EnvVariable> }
  | { readonly projectId: string; readonly error: string }

export function ProjectEnvironment({ project }: { readonly project: Project }) {
  const load = useAtomSet(projectEnvironmentAtom, { mode: "promiseExit" })
  const save = useAtomSet(setProjectEnvironmentAtom, { mode: "promiseExit" })
  const [loaded, setLoaded] = useState<Loaded>()
  const projectId = project.id

  useEffect(() => {
    let current = true
    void load({ payload: { projectId } }).then((exit) => {
      if (!current) return
      setLoaded(
        Exit.isFailure(exit)
          ? { projectId, error: describeCause(exit.cause) }
          : { projectId, variables: exit.value.variables },
      )
    })
    return () => {
      current = false
    }
  }, [load, projectId])

  const current = loaded?.projectId === projectId ? loaded : undefined

  return (
    <SettingsGroup title="Environment">
      <SettingsNote>
        For this project's new agents, terminals and scripts. Stored in a file only you can read.
      </SettingsNote>
      <SettingsRows>
        {current === undefined ? (
          <div className="flex items-center gap-2 py-2 text-2sm text-muted-foreground">
            <Spinner /> Reading the environment…
          </div>
        ) : "error" in current ? (
          <ErrorNote title="The environment could not be read" message={current.error} />
        ) : (
          <VariablesEditor
            key={projectId}
            variables={current.variables}
            onSave={async (variables) =>
              failureMessage(await save({ payload: { projectId, environment: { variables } } }))
            }
          />
        )}
      </SettingsRows>
    </SettingsGroup>
  )
}
