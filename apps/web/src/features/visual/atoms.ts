import type { CaptureFrame, SessionId, VisualStep } from "@humanity/contracts"
import { Atom } from "effect/reactivity"
import { dialogState } from "@/lib/dialogState"
import { HumanityClient, keys } from "@/lib/rpc"

export const evidenceAtom = Atom.family((sessionId: SessionId) =>
  HumanityClient.query(
    "Captures.evidence",
    { sessionId },
    { reactivityKeys: [keys.evidence(sessionId)] },
  ),
)
export const captureImageAtom = Atom.family((key: string) => {
  const { sessionId, captureId } = JSON.parse(key) as {
    readonly sessionId: SessionId
    readonly captureId: string
  }
  return HumanityClient.query("Captures.image", { sessionId, captureId })
})
export const addCaptureAtom = HumanityClient.mutation("Captures.add")
export const setMasksAtom = HumanityClient.mutation("Captures.setMasks")
export const removeCaptureAtom = HumanityClient.mutation("Captures.remove")
export const saveFlowAtom = HumanityClient.mutation("Captures.saveFlow")
export const removeFlowAtom = HumanityClient.mutation("Captures.removeFlow")
export const recordResultAtom = HumanityClient.mutation("Captures.recordResult")

export type VisualView = "compare" | "sizes" | "steps"

export interface VisualRequest {
  readonly sessionId: SessionId
  readonly view?: VisualView | undefined
  readonly pairId?: string | undefined
  /** Steps just recorded, not saved yet. */
  readonly steps?: ReadonlyArray<VisualStep> | undefined
  readonly left?: number | undefined
}

export const visualDialog = dialogState<VisualRequest>()

export interface PageCapture {
  readonly png: Uint8Array
  readonly frame: CaptureFrame
  readonly consoleErrors: number
  readonly networkErrors: number
}

/** The page the thread's Browser shows, while it shows one Humanity can look into. */
export interface PageStage {
  readonly url: () => string | null
  readonly capture: () => Promise<PageCapture>
  /** Opens the same page at the same size and scroll position as an earlier picture. */
  readonly match: (frame: CaptureFrame) => Promise<void>
}

const stages = new Map<string, PageStage>()

export const registerStage = (sessionId: string, stage: PageStage): (() => void) => {
  stages.set(sessionId, stage)
  return () => {
    if (stages.get(sessionId) === stage) stages.delete(sessionId)
  }
}

export const pageStage = (sessionId: string): PageStage | undefined => stages.get(sessionId)
