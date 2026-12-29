import { HumanityClient, keys } from "@/lib/rpc"

export const outcomeHistoryAtom = HumanityClient.query("Outcomes.history", undefined, {
  reactivityKeys: [keys.outcomes],
})
export const outcomePreferencesAtom = HumanityClient.query("Outcomes.preferences", undefined, {
  reactivityKeys: [keys.outcomes],
})
export const setOutcomePreferencesAtom = HumanityClient.mutation("Outcomes.setPreferences")
export const setTaskCategoryAtom = HumanityClient.mutation("Outcomes.setCategory")
export const excludeOutcomesAtom = HumanityClient.mutation("Outcomes.setExcluded")
export const markUndoneAtom = HumanityClient.mutation("Outcomes.markUndone")
export const resetOutcomesAtom = HumanityClient.mutation("Outcomes.reset")

export const forecastsAtom = HumanityClient.query("Activity.forecasts", undefined, {
  reactivityKeys: [keys.forecasts],
})
