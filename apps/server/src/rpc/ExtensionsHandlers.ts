import { ExtensionsRpcs, mcpServerIsOn } from "@humanity/contracts"
import { Effect } from "effect"
import { ExtensionsService } from "../services/ExtensionsService.ts"
import { ProjectService } from "../services/ProjectService.ts"

export const ExtensionsHandlers = ExtensionsRpcs.toLayer(
  Effect.gen(function* () {
    const extensions = yield* ExtensionsService
    const projects = yield* ProjectService
    return ExtensionsRpcs.of({
      "Extensions.list": ({ projectId }) =>
        projectId === null
          ? extensions.list(undefined)
          : Effect.flatMap(projects.get(projectId), (project) =>
              extensions.list(project.localPath, project.settings.trustRepositorySettings).pipe(
                Effect.map((found) => ({
                  ...found,
                  mcpServers: found.mcpServers.map((server) => {
                    const inProject = mcpServerIsOn(server, project.settings.mcpServers)
                    return inProject === server.enabled ? server : { ...server, inProject }
                  }),
                })),
              ),
            ),
      "Extensions.saveMcpServer": ({ previousName, name, transport }) =>
        extensions.saveMcpServer(previousName, name, transport),
      "Extensions.importMcpServers": ({ json }) => extensions.importMcpServers(json),
      "Extensions.setMcpServerEnabled": ({ name, enabled }) =>
        extensions.setMcpServerEnabled(name, enabled),
      "Extensions.removeMcpServer": ({ name }) => extensions.removeMcpServer(name),
      "Extensions.checkMcpServer": ({ name }) => extensions.checkMcpServer(name),
      "Extensions.signInMcpServer": ({ name }) => extensions.signInMcpServer(name),
      "Extensions.signOutMcpServer": ({ name }) => extensions.signOutMcpServer(name),
      "Extensions.saveSkill": ({ previousName, skill }) =>
        extensions.saveSkill(previousName, skill),
      "Extensions.removeSkill": ({ name }) => extensions.removeSkill(name),
    })
  }),
)
