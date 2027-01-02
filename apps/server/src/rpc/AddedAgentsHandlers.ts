import {
  ADDED_PROVIDER,
  AddedAgentsRpcs,
  ExtensionInvalid,
  NO_AGENT_SETUP,
} from "@humanity/contracts"
import { Effect } from "effect"
import { AgentSetups } from "../services/AgentSetups.ts"
import { AddedAgents } from "../acp/AddedAgents.ts"
import { openForCommand } from "../terminal/commandTerminal.ts"
import { TerminalService } from "../terminal/TerminalService.ts"

export const AddedAgentsHandlers = AddedAgentsRpcs.toLayer(
  Effect.gen(function* () {
    const agents = yield* AddedAgents
    const setups = yield* AgentSetups
    const terminals = yield* TerminalService
    return AddedAgentsRpcs.of({
      "AddedAgents.list": ({ refresh }) => agents.list({ refresh }),
      "AddedAgents.listed": () => agents.listed,
      "AddedAgents.add": ({ source }) => agents.add(source),
      "AddedAgents.update": ({ id }) => agents.update(id),
      "AddedAgents.signIn": ({ id, signInId }) =>
        Effect.gen(function* () {
          const command = yield* agents.signIn(id, signInId)
          if (command === undefined) return { _tag: "Done" } as const
          const { terminal, line } = yield* openForCommand(
            terminals,
            { _tag: "Home" },
            command,
          ).pipe(Effect.mapError((reason) => new ExtensionInvalid({ reason })))
          yield* terminals
            .agentWrite(terminal.id, `${line}\r`)
            .pipe(Effect.mapError((error) => new ExtensionInvalid({ reason: error.message })))
          return { _tag: "InTerminal", terminal } as const
        }),
      "AddedAgents.stopSignIn": ({ id }) => agents.stopSignIn(id),
      "AddedAgents.remove": ({ id }) =>
        agents
          .remove(id)
          .pipe(Effect.andThen(setups.set(ADDED_PROVIDER, id, NO_AGENT_SETUP)), Effect.ignore),
    })
  }),
)
