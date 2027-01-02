import { useAtomValue } from "@effect/atom-react"
import type { McpServer, ProjectId } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { extensionsAtom } from "./atoms.ts"
import { usableServers } from "./prompt.ts"

const NO_SERVERS: ReadonlyArray<McpServer> = []

/** The MCP servers the agents of a project get. */
export const useServers = (projectId: ProjectId | undefined): ReadonlyArray<McpServer> => {
  const result = useAtomValue(extensionsAtom(projectId ?? null))
  return projectId !== undefined && AsyncResult.isSuccess(result)
    ? usableServers(result.value.mcpServers)
    : NO_SERVERS
}
