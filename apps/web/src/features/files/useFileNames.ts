import { useAtomSet } from "@effect/atom-react"
import type { SessionId } from "@humanity/contracts"
import { Exit } from "effect"
import { useEffect, useState } from "react"
import { searchSessionFilesAtom } from "@/features/session/atoms"

const NONE: ReadonlyArray<string> = []

/** The files whose name matches, best first. The last answer stays until the next one is in. */
export const useFileNames = (
  sessionId: SessionId,
  query: string,
  recent: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const search = useAtomSet(searchSessionFilesAtom, { mode: "promiseExit" })
  const [found, setFound] = useState(NONE)
  useEffect(() => {
    if (query === "") return
    let current = true
    void search({ payload: { sessionId, query, recent: [...recent] } }).then((exit) => {
      if (!current || Exit.isFailure(exit)) return
      setFound(exit.value.filter((entry) => entry.kind === "file").map((entry) => entry.path))
    })
    return () => {
      current = false
    }
  }, [query, recent, search, sessionId])
  return query === "" ? NONE : found
}
