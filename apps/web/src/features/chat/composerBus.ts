import { useSyncExternalStore } from "react"
import type { ModelChoice } from "@/features/providers/models"
import type { BlockLabel, InsertBlock } from "./blocks.ts"

export interface ComposerTarget {
  readonly block: InsertBlock
  readonly attach: (files: ReadonlyArray<File>) => void
  readonly text: () => string
  /** Puts this text in place of the draft's, mentioning these files of the project. */
  readonly fill: (text: string, files?: ReadonlyArray<string>) => void
  readonly pickModel: (choice: ModelChoice) => void
  readonly dropAttachment: (id: string) => void
}

export const composerTarget = (key: string): ComposerTarget | undefined => targets.get(key)

const targets = new Map<string, ComposerTarget>()
const listeners = new Set<() => void>()

const changed = () => {
  for (const listener of listeners) listener()
}

export const registerComposer = (key: string, target: ComposerTarget): (() => void) => {
  targets.set(key, target)
  changed()
  return () => {
    if (targets.get(key) !== target) return
    targets.delete(key)
    changed()
  }
}

export const sendToComposer = (key: string, text: string, label?: BlockLabel): boolean => {
  const target = targets.get(key)
  if (target === undefined) return false
  target.block(text, label)
  return true
}

export const attachToComposer = (key: string, files: ReadonlyArray<File>): boolean => {
  const target = targets.get(key)
  if (target === undefined) return false
  target.attach(files)
  return true
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const useHasComposer = (key: string | undefined): boolean =>
  useSyncExternalStore(subscribe, () => key !== undefined && targets.has(key))
