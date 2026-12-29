import { useAtomValue } from "@effect/atom-react"
import type { ProjectId, PromptTemplate, Skill } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { type KeyboardEvent, type RefObject, useState } from "react"
import { extensionsAtom } from "@/features/extensions/atoms"
import { applySlashSkill, type SlashOption, slashOptions, slashQuery } from "./composerKeys.ts"

export interface SlashMenuState {
  readonly options: ReadonlyArray<SlashOption>
  readonly highlighted: number
  readonly highlight: (index: number) => void
  readonly pick: (option: SlashOption) => void
}

const NO_SKILLS: ReadonlyArray<Skill> = []
const NO_OPTIONS: ReadonlyArray<SlashOption> = []

export const useSlashMenu = ({
  projectId,
  text,
  setText,
  textarea,
  disabled,
  templates,
  onTemplate,
}: {
  readonly projectId: ProjectId | undefined
  readonly text: string
  readonly setText: (text: string) => void
  readonly textarea: RefObject<HTMLTextAreaElement | null>
  readonly disabled: boolean
  readonly templates: ReadonlyArray<PromptTemplate>
  readonly onTemplate: (template: PromptTemplate) => void
}) => {
  const result = useAtomValue(extensionsAtom(projectId ?? null))
  const all =
    projectId !== undefined && AsyncResult.isSuccess(result) ? result.value.skills : NO_SKILLS
  const [dismissed, setDismissed] = useState<string>()
  const [highlight, setHighlight] = useState({ query: "", index: 0 })
  const query = disabled || dismissed === text ? undefined : slashQuery(text, text.length)
  const options =
    query === undefined ? NO_OPTIONS : slashOptions(templates, all, query).slice(0, 40)
  const index =
    highlight.query === query ? Math.min(highlight.index, Math.max(0, options.length - 1)) : 0

  const pick = (option: SlashOption) => {
    if (option.type === "template") return onTemplate(option.template)
    const next = applySlashSkill(text, option.skill.invocation)
    setText(next.text)
    requestAnimationFrame(() => {
      textarea.current?.focus()
      textarea.current?.setSelectionRange(next.caret, next.caret)
    })
  }

  const menu: SlashMenuState | undefined =
    query === undefined || all.length + templates.length === 0
      ? undefined
      : {
          options,
          highlighted: index,
          highlight: (next) => setHighlight({ query, index: next }),
          pick,
        }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (menu === undefined || query === undefined) return false
    if (event.key === "Escape") {
      event.preventDefault()
      setDismissed(text)
      return true
    }
    if (options.length === 0) return false
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      const step = event.key === "ArrowDown" ? 1 : -1
      setHighlight({ query, index: (index + step + options.length) % options.length })
      return true
    }
    if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
      const option = options[index]
      if (option === undefined) return false
      event.preventDefault()
      pick(option)
      return true
    }
    return false
  }

  return { menu, onKeyDown }
}
