import type { ForgeLookup, ProjectId, SessionId } from "@humanity/contracts"
import { Atom } from "effect/reactivity"
import { THREAD_IDLE_TTL } from "@/features/session/atoms"
import { HumanityClient } from "@/lib/rpc"

const CARD_IDLE_TTL = "5 minutes"

const cardAtom = Atom.family((key: string) =>
  HumanityClient.query("PullRequests.lookup", { link: JSON.parse(key) as ForgeLookup }).pipe(
    Atom.setIdleTTL(CARD_IDLE_TTL),
  ),
)

export const forgeCardAtom = (link: ForgeLookup) => cardAtom(JSON.stringify(link))

export const forgeHomeAtom = Atom.family((projectId: ProjectId) =>
  HumanityClient.query("PullRequests.home", { projectId }).pipe(Atom.setIdleTTL(CARD_IDLE_TTL)),
)

export const latestReplyAtom = Atom.family((sessionId: SessionId) =>
  HumanityClient.query("Sessions.latestReply", { sessionId }).pipe(Atom.setIdleTTL("5 seconds")),
)

export const excerptAtom = Atom.family((key: string) => {
  const slash = key.indexOf("/")
  return HumanityClient.query("Files.read", {
    sessionId: key.slice(0, slash) as SessionId,
    path: key.slice(slash + 1),
  }).pipe(Atom.setIdleTTL(THREAD_IDLE_TTL))
})
