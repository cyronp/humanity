import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { AddedAgent, AddedAgentSource, ListedAgent } from "../domain/AddedAgent.ts"
import { ExtensionInvalid } from "../Errors.ts"

export const AddedAgentsRpcs = RpcGroup.make(
  Rpc.make("AddedAgents.list", {
    payload: { refresh: Schema.Boolean },
    success: Schema.Array(AddedAgent),
  }),
  Rpc.make("AddedAgents.listed", {
    success: Schema.Array(ListedAgent),
    error: ExtensionInvalid,
  }),
  Rpc.make("AddedAgents.add", {
    payload: { source: AddedAgentSource },
    success: AddedAgent,
    error: ExtensionInvalid,
  }),
  Rpc.make("AddedAgents.update", {
    payload: { id: Schema.String },
    success: AddedAgent,
    error: ExtensionInvalid,
  }),
  Rpc.make("AddedAgents.remove", { payload: { id: Schema.String } }),
)
