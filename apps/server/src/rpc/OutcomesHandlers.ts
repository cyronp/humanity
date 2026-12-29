import { OutcomesRpcs } from "@humanity/contracts"
import { Effect } from "effect"
import { OutcomeService } from "../services/OutcomeService.ts"
import { PreferencesService } from "../services/PreferencesService.ts"

export const OutcomesHandlers = OutcomesRpcs.toLayer(
  Effect.gen(function* () {
    const outcomes = yield* OutcomeService
    const preferences = yield* PreferencesService
    return OutcomesRpcs.of({
      "Outcomes.history": () => outcomes.history,
      "Outcomes.setCategory": ({ sessionId, category }) =>
        outcomes.setCategory(sessionId, category),
      "Outcomes.setExcluded": ({ sessionIds, excluded }) =>
        outcomes.setExcluded(sessionIds, excluded),
      "Outcomes.markUndone": ({ groupId, undone }) => outcomes.markUndone(groupId, undone),
      "Outcomes.reset": () => outcomes.reset,
      "Outcomes.preferences": () => preferences.models,
      "Outcomes.setPreferences": ({ preferences: next }) => preferences.setModels(next),
    })
  }),
)
