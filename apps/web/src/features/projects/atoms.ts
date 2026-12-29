import { useAtomValue } from "@effect/atom-react"
import { type FolderEntry, NO_PROJECT, type Project, type ProjectId } from "@humanity/contracts"
import { Effect } from "effect"
import { Atom, AsyncResult } from "effect/reactivity"
import type { FolderQuery } from "@/features/github/repoInput"
import { HumanityClient, keys } from "@/lib/rpc"

export const projectsAtom = HumanityClient.query("Projects.list", undefined, {
  reactivityKeys: [keys.projects],
})

export const threadProjectsAtom = Atom.map(projectsAtom, (result) =>
  AsyncResult.map(result, (projects): ReadonlyArray<Project> => [...projects, NO_PROJECT]),
)

export const recentFoldersAtom = HumanityClient.query("Projects.recentFolders", undefined, {
  reactivityKeys: [keys.projects],
})

export const addLocalProjectAtom = HumanityClient.mutation("Projects.addLocal")

export const removeProjectAtom = HumanityClient.mutation("Projects.remove")

export const setDefaultAutonomyAtom = HumanityClient.mutation("Projects.setDefaultAutonomy")

export const projectIconAtom = Atom.family((projectId: ProjectId) =>
  HumanityClient.query("Projects.icon", { projectId }, { reactivityKeys: [keys.projects] }).pipe(
    Atom.keepAlive,
  ),
)

export const folderQueryAtom = Atom.make<FolderQuery | undefined>(undefined)

export interface FolderMatches {
  readonly query: FolderQuery
  readonly entries: ReadonlyArray<FolderEntry>
}

export const foldersAtom = HumanityClient.runtime.atom((get) => {
  const query = get(folderQueryAtom)
  if (query === undefined) return Effect.succeed<FolderMatches | undefined>(undefined)
  return Effect.sleep("120 millis").pipe(
    Effect.andThen(HumanityClient.use((client) => client("Projects.listFolders", query))),
    Effect.map((entries): FolderMatches | undefined => ({ query, entries })),
  )
})

export const renameProjectAtom = HumanityClient.mutation("Projects.rename")

export const repoConfigAtom = Atom.family((projectId: ProjectId) =>
  HumanityClient.query(
    "Projects.repoConfig",
    { projectId },
    { reactivityKeys: [keys.projects, keys.repoConfig(projectId)] },
  ),
)

export const trustRepoConfigAtom = HumanityClient.mutation("Projects.trustRepoConfig")

export const addPermissionRuleAtom = HumanityClient.mutation("Projects.addPermissionRule")

export const setProjectSettingsAtom = HumanityClient.mutation("Projects.setSettings")
export const discoverProjectChecksAtom = HumanityClient.mutation("Projects.discoverChecks")

export const useProject = (projectId: string): Project | undefined => {
  const result = useAtomValue(threadProjectsAtom)
  return AsyncResult.isSuccess(result)
    ? result.value.find((project) => project.id === projectId)
    : undefined
}
export const projectEnvironmentAtom = HumanityClient.mutation("Projects.environment")
export const setProjectEnvironmentAtom = HumanityClient.mutation("Projects.setEnvironment")
