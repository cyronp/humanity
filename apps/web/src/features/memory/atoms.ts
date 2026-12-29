import { type AgentProvider, ProjectId, SessionId } from "@humanity/contracts"
import { Atom } from "effect/reactivity"
import { openSettings } from "@/features/settings/settings"
import { dialogState } from "@/lib/dialogState"
import { HumanityClient, keys } from "@/lib/rpc"

export const EVERY_PROJECT = "every"

/** The memories of one project with the ones for every project, or all there are. */
export const memoriesAtom = Atom.family((scope: string) =>
  HumanityClient.query(
    "Memory.list",
    { projectId: scope === EVERY_PROJECT ? null : ProjectId.make(scope) },
    { reactivityKeys: [keys.memory] },
  ),
)

export const memorySelectionAtom = Atom.family((key: string) => {
  const { projectId, provider, sessionId, excluded } = JSON.parse(key) as {
    readonly projectId: string
    readonly provider: AgentProvider
    readonly sessionId?: string
    readonly excluded?: ReadonlyArray<string>
  }
  return HumanityClient.query(
    "Memory.selection",
    {
      projectId: ProjectId.make(projectId),
      provider,
      ...(sessionId === undefined ? {} : { sessionId: SessionId.make(sessionId) }),
      ...(excluded === undefined ? {} : { excluded }),
    },
    { reactivityKeys: [keys.memory] },
  )
})

export const memoryDeliveriesAtom = Atom.family((sessionId: SessionId) =>
  HumanityClient.query("Memory.deliveries", { sessionId }, { reactivityKeys: [keys.memory] }),
)

export const architectureDecisionsAtom = Atom.family((scope: string) =>
  HumanityClient.query(
    "Memory.decisions",
    { projectId: scope === EVERY_PROJECT ? null : ProjectId.make(scope) },
    { reactivityKeys: [keys.memory] },
  ),
)

export const saveMemoryAtom = HumanityClient.mutation("Memory.save")
export const changeMemoryAtom = HumanityClient.mutation("Memory.change")
export const removeMemoryAtom = HumanityClient.mutation("Memory.remove")
export const excludeMemoryAtom = HumanityClient.mutation("Memory.exclude")
export const memoryExportPreviewAtom = HumanityClient.mutation("Memory.exportPreview")
export const exportMemoryAtom = HumanityClient.mutation("Memory.export")
export const importMemoryAtom = HumanityClient.mutation("Memory.import")
export const saveArchitectureDecisionAtom = HumanityClient.mutation("Memory.saveDecision")
export const removeArchitectureDecisionAtom = HumanityClient.mutation("Memory.removeDecision")

export const memoryFilesDialog = dialogState<{ readonly projectId: ProjectId }>()

export const openMemories = (projectId?: string): void =>
  openSettings("memory", projectId ?? EVERY_PROJECT)
