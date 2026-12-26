import { useAtomValue } from "@effect/atom-react"
import { DEFAULT_THREAD_PREFERENCES } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { HumanityClient, keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"

const threadPreferencesAtom = HumanityClient.query("Preferences.getThreads", undefined, {
  reactivityKeys: [keys.preferences],
})

const setThreadPreferencesAtom = HumanityClient.mutation("Preferences.setThreads")

export const useThreadPreferences = () => {
  const result = useAtomValue(threadPreferencesAtom)
  const { run: save, error } = useAction(setThreadPreferencesAtom)
  const ready = AsyncResult.isSuccess(result)
  const { archiveMergedSince } = ready ? result.value : DEFAULT_THREAD_PREFERENCES

  const setArchivesMerged = async (on: boolean) => {
    await save({
      payload: { threads: { archiveMergedSince: on ? new Date().toISOString() : null } },
      reactivityKeys: [keys.preferences],
    })
  }

  return { archivesMerged: archiveMergedSince !== null, ready, setArchivesMerged, error }
}
