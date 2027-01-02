import { ADDED_PROVIDER, AddedAgentsRpcs, NO_AGENT_SETUP } from "@humanity/contracts"
import { Effect } from "effect"
import { AgentSetups } from "../services/AgentSetups.ts"
import { AddedAgents } from "../acp/AddedAgents.ts"

export const AddedAgentsHandlers = AddedAgentsRpcs.toLayer(
  Effect.gen(function* () {
    const agents = yield* AddedAgents
    const setups = yield* AgentSetups
    return AddedAgentsRpcs.of({
      "AddedAgents.list": ({ refresh }) => agents.list({ refresh }),
      "AddedAgents.listed": () => agents.listed,
      "AddedAgents.add": ({ source }) => agents.add(source),
      "AddedAgents.update": ({ id }) => agents.update(id),
      "AddedAgents.remove": ({ id }) =>
        agents
          .remove(id)
          .pipe(Effect.andThen(setups.set(ADDED_PROVIDER, id, NO_AGENT_SETUP)), Effect.ignore),
    })
  }),
)
