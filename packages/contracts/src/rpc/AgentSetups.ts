import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { AgentSetup } from "../domain/AgentSetup.ts"
import { AgentProvider } from "../domain/Provider.ts"
import { AgentSetupInvalid } from "../Errors.ts"

const which = {
  provider: AgentProvider,
  /** Which of the agents the human added; of no use to Humanity's own. */
  agentId: Schema.NullOr(Schema.String),
}

export const AgentSetupsRpcs = RpcGroup.make(
  Rpc.make("AgentSetups.get", { payload: which, success: AgentSetup }),
  Rpc.make("AgentSetups.set", {
    payload: { ...which, setup: AgentSetup },
    success: AgentSetup,
    error: AgentSetupInvalid,
  }),
)
