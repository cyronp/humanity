import { AddedAgentsRpcs } from "@humanity/contracts"
import { Effect } from "effect"
import { AddedAgents } from "../acp/AddedAgents.ts"

export const AddedAgentsHandlers = AddedAgentsRpcs.toLayer(
  Effect.gen(function* () {
    const agents = yield* AddedAgents
    return AddedAgentsRpcs.of({
      "AddedAgents.list": ({ refresh }) => agents.list({ refresh }),
      "AddedAgents.listed": () => agents.listed,
      "AddedAgents.add": ({ source }) => agents.add(source),
      "AddedAgents.update": ({ id }) => agents.update(id),
      "AddedAgents.remove": ({ id }) => agents.remove(id),
    })
  }),
)
