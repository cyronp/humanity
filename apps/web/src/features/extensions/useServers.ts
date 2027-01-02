import { useAtomValue } from "@effect/atom-react"
import type { McpServer, ProjectId, Skill } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { extensionsAtom } from "./atoms.ts"
import { usableServers, usableSkills } from "./prompt.ts"

const NO_SERVERS: ReadonlyArray<McpServer> = []

/** The MCP servers the agents of a project get. */
export const useServers = (projectId: ProjectId | undefined): ReadonlyArray<McpServer> => {
  const result = useAtomValue(extensionsAtom(projectId ?? null))
  return projectId !== undefined && AsyncResult.isSuccess(result)
    ? usableServers(result.value.mcpServers)
    : NO_SERVERS
}

const NO_SKILLS: ReadonlyArray<Skill> = []

export const useSkills = (projectId: ProjectId | undefined): ReadonlyArray<Skill> => {
  const result = useAtomValue(extensionsAtom(projectId ?? null))
  return projectId !== undefined && AsyncResult.isSuccess(result)
    ? usableSkills(result.value.skills)
    : NO_SKILLS
}
