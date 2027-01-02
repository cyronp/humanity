import type { Preset, ProjectId } from "@humanity/contracts"
import { AsyncResult, Atom } from "effect/reactivity"
import { extensionsAtom } from "@/features/extensions/atoms"
import { projectsAtom } from "@/features/projects/atoms"
import { HumanityClient, keys } from "@/lib/rpc"
import { type Choices, choicesOf } from "./presets.ts"

export const presetsAtom = HumanityClient.query("Presets.list", undefined, {
  reactivityKeys: [keys.presets],
})
export const savePresetAtom = HumanityClient.mutation("Presets.save")
export const removePresetAtom = HumanityClient.mutation("Presets.remove")

const NONE: ReadonlyArray<Preset> = []

export const knownPresetsAtom = Atom.make((get): ReadonlyArray<Preset> => {
  const result = get(presetsAtom)
  return AsyncResult.isSuccess(result) ? result.value : NONE
})

/** The skills and servers a preset can use, from every project. */
export const presetChoicesAtom = Atom.make((get): Choices => {
  const projects = get(projectsAtom)
  const places: ReadonlyArray<{ readonly id: ProjectId | null; readonly name?: string }> = [
    { id: null },
    ...(AsyncResult.isSuccess(projects) ? projects.value : []),
  ]
  const read = places.map(({ id, name }) => ({ place: name, result: get(extensionsAtom(id)) }))
  return choicesOf(
    read.flatMap(({ place, result }) =>
      AsyncResult.isSuccess(result) ? [{ place, extensions: result.value }] : [],
    ),
    {
      complete:
        AsyncResult.isSuccess(projects) &&
        read.every(({ result }) => AsyncResult.isSuccess(result)),
      failed:
        AsyncResult.isFailure(projects) || read.some(({ result }) => AsyncResult.isFailure(result)),
    },
  )
})
