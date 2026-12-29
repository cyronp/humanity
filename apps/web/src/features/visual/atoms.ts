import type { CaptureFrame, SessionId, VisualStep } from "@humanity/contracts"
import { Atom } from "effect/reactivity"
import { useSyncExternalStore } from "react"
import { guestPanel } from "@/features/session/panel/guests"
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

export const visualPanel = guestPanel<VisualRequest>("visual")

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
const watchers = new Set<() => void>()
const changed = () => watchers.forEach((watcher) => watcher())

export const registerStage = (sessionId: string, stage: PageStage): (() => void) => {
  stages.set(sessionId, stage)
  changed()
  return () => {
    if (stages.get(sessionId) !== stage) return
    stages.delete(sessionId)
    changed()
  }
}

const watch = (watcher: () => void) => {
  watchers.add(watcher)
  return () => {
    watchers.delete(watcher)
  }
}

/** Follows the Browser: it may open or close its page while the pictures are shown. */
export const usePageStage = (sessionId: string): PageStage | undefined =>
  useSyncExternalStore(watch, () => stages.get(sessionId))
