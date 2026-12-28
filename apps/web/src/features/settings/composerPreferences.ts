import { useAtomValue } from "@effect/atom-react"
import { DEFAULT_COMPOSER_PREFERENCES } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { HumanityClient, keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"

const composerPreferencesAtom = HumanityClient.query("Preferences.getComposer", undefined, {
  reactivityKeys: [keys.preferences],
})

const setComposerPreferencesAtom = HumanityClient.mutation("Preferences.setComposer")

export const useSuggestsPrompts = (): boolean => {
  const result = useAtomValue(composerPreferencesAtom)
  return AsyncResult.isSuccess(result) && result.value.suggestPrompts
}

export const useComposerPreferences = () => {
  const result = useAtomValue(composerPreferencesAtom)
  const { run: save, error } = useAction(setComposerPreferencesAtom)
  const ready = AsyncResult.isSuccess(result)
  const { suggestPrompts } = ready ? result.value : DEFAULT_COMPOSER_PREFERENCES

  const setSuggestPrompts = async (on: boolean) => {
    await save({
      payload: { composer: { suggestPrompts: on } },
      reactivityKeys: [keys.preferences],
    })
  }

  return { suggestPrompts, ready, setSuggestPrompts, error }
}
