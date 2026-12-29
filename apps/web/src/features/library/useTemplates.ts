import { useAtomValue } from "@effect/atom-react"
import type { ProjectId, PromptTemplate } from "@humanity/contracts"
import { AsyncResult, Atom } from "effect/reactivity"
import { useEffect, useMemo, useRef } from "react"
import { type PaletteCommand, usePaletteCommands } from "@/features/palette/registry"
import { useTool } from "@/features/workflow/useWorkflow"
import { templatesAtom } from "./atoms.ts"

const NONE: ReadonlyArray<PromptTemplate> = []

const usableAtom = Atom.family((on: boolean) =>
  Atom.make((get): ReadonlyArray<PromptTemplate> => {
    const result = on ? get(templatesAtom) : undefined
    return result !== undefined && AsyncResult.isSuccess(result) ? result.value : NONE
  }),
)

/** The templates a message of this project can start from. None while the tool is off. */
export const useTemplates = (projectId: ProjectId | undefined): ReadonlyArray<PromptTemplate> => {
  const all = useAtomValue(usableAtom(useTool("library")))
  return useMemo(
    () => all.filter((each) => each.projectId === null || each.projectId === projectId),
    [all, projectId],
  )
}

/** Offers each template in the command palette, for the message box on screen. */
export const useTemplateCommands = (
  templates: ReadonlyArray<PromptTemplate>,
  apply: (template: PromptTemplate) => void,
): void => {
  const latest = useRef(apply)
  useEffect(() => {
    latest.current = apply
  })
  const commands = useMemo(
    (): ReadonlyArray<PaletteCommand> =>
      templates.map((template) => ({
        id: `template.${template.id}`,
        title: template.name,
        group: "Templates",
        keywords: ["template", "prompt", "saved", "reuse"],
        run: () => latest.current(template),
      })),
    [templates],
  )
  usePaletteCommands("templates", commands)
}
