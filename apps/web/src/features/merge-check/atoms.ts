import { HumanityClient } from "@/lib/rpc"

export const mergeCandidatesAtom = HumanityClient.mutation("Git.mergeCandidates")
export const checkMergeAtom = HumanityClient.mutation("Git.checkMerge")
