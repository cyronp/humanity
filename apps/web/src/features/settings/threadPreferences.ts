import { useAtomValue } from "@effect/atom-react"
import { DEFAULT_THREAD_PREFERENCES, type ThreadPreferences } from "@humanity/contracts"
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
  const threads = ready ? result.value : DEFAULT_THREAD_PREFERENCES

  const change = (changed: Partial<ThreadPreferences>) =>
    save({
      payload: { threads: { ...threads, ...changed } },
      reactivityKeys: [keys.preferences],
    })

  return {
    archivesMerged: threads.archiveMergedSince !== null,
    goesOnAfterRestart: threads.goOnAfterRestart,
    splitsWork: threads.splitWork,
    ready,
    setArchivesMerged: (on: boolean) =>
      change({ archiveMergedSince: on ? new Date().toISOString() : null }),
    setGoesOnAfterRestart: (on: boolean) => change({ goOnAfterRestart: on }),
    setSplitsWork: (on: boolean) => change({ splitWork: on }),
    error,
  }
}
