import type { ProjectId } from "@humanity/contracts"
import { Atom } from "effect/reactivity"
import { HumanityClient, keys } from "@/lib/rpc"

export const extensionsAtom = Atom.family((projectId: ProjectId | null) =>
  HumanityClient.query("Extensions.list", { projectId }, { reactivityKeys: [keys.extensions] }),
)

/** Runs when first read, and again after a server changes. */
export const mcpServerCheckAtom = Atom.family((name: string) =>
  HumanityClient.query(
    "Extensions.checkMcpServer",
    { name },
    { reactivityKeys: [keys.extensions], timeToLive: "5 minutes" },
  ),
)

export const signInMcpServerAtom = HumanityClient.mutation("Extensions.signInMcpServer")
export const signOutMcpServerAtom = HumanityClient.mutation("Extensions.signOutMcpServer")
export const saveMcpServerAtom = HumanityClient.mutation("Extensions.saveMcpServer")
export const importMcpServersAtom = HumanityClient.mutation("Extensions.importMcpServers")
export const setMcpServerEnabledAtom = HumanityClient.mutation("Extensions.setMcpServerEnabled")
export const removeMcpServerAtom = HumanityClient.mutation("Extensions.removeMcpServer")
export const saveSkillAtom = HumanityClient.mutation("Extensions.saveSkill")
export const setSkillEnabledAtom = HumanityClient.mutation("Extensions.setSkillEnabled")
export const removeSkillAtom = HumanityClient.mutation("Extensions.removeSkill")
