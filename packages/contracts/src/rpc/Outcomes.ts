import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ModelIntelligencePreferences, OutcomeHistory, TaskCategory } from "../domain/Outcomes.ts"
import { SessionId } from "../domain/Session.ts"
import { CompareUnavailable } from "../Errors.ts"

export const OutcomesRpcs = RpcGroup.make(
  Rpc.make("Outcomes.history", { success: OutcomeHistory }),
  Rpc.make("Outcomes.setCategory", {
    payload: { sessionId: SessionId, category: TaskCategory },
  }),
  Rpc.make("Outcomes.setExcluded", {
    payload: { sessionIds: Schema.Array(SessionId), excluded: Schema.Boolean },
  }),
  Rpc.make("Outcomes.markUndone", {
    payload: { groupId: Schema.String, undone: Schema.Boolean },
    error: CompareUnavailable,
  }),
  Rpc.make("Outcomes.reset", {}),
  Rpc.make("Outcomes.preferences", { success: ModelIntelligencePreferences }),
  Rpc.make("Outcomes.setPreferences", {
    payload: { preferences: ModelIntelligencePreferences },
    success: ModelIntelligencePreferences,
  }),
)
