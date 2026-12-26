import { useAtomSet } from "@effect/atom-react"
import type { Session } from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { Exit } from "effect"
import { useCallback } from "react"
import type { TurnEnd } from "@/features/chat/transcriptActions"
import { describeCause } from "@/lib/errors"
import { keys } from "@/lib/rpc"
import { forkAtom } from "./atoms.ts"

/** Forks the thread, from a response or as it is now, and opens the new one. Resolves to what went wrong. */
export const useFork = ({
  id,
  projectId,
}: Session): ((turn?: TurnEnd) => Promise<string | undefined>) => {
  const fork = useAtomSet(forkAtom, { mode: "promiseExit" })
  const navigate = useNavigate()
  return useCallback(
    async (turn) => {
      const message = turn?.nextMessage
      const exit = await fork({
        payload: { sessionId: id, ...(message === undefined ? {} : { messageId: message.id }) },
        reactivityKeys: [keys.sessions(projectId)],
      })
      if (Exit.isFailure(exit)) return describeCause(exit.cause)
      void navigate({
        to: "/projects/$projectId/sessions/$sessionId",
        params: { projectId: exit.value.projectId, sessionId: exit.value.id },
      })
      return undefined
    },
    [fork, id, navigate, projectId],
  )
}
