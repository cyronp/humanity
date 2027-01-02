import { AgentSetupsRpcs } from "@humanity/contracts"
import { Effect } from "effect"
import { AgentSetups } from "../services/AgentSetups.ts"

export const AgentSetupsHandlers = AgentSetupsRpcs.toLayer(
  Effect.gen(function* () {
    const setups = yield* AgentSetups
    return AgentSetupsRpcs.of({
      "AgentSetups.get": ({ provider, agentId }) => setups.get(provider, agentId),
      "AgentSetups.set": ({ provider, agentId, setup }) => setups.set(provider, agentId, setup),
    })
  }),
)
