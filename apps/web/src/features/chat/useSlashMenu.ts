import { useAtomValue } from "@effect/atom-react"
import type { ProjectId, Skill } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { type KeyboardEvent, type RefObject, useState } from "react"
import { extensionsAtom } from "@/features/extensions/atoms"
import { applySlashSkill, rankSkills, slashQuery } from "./composerKeys.ts"

export interface SlashMenuState {
  readonly skills: ReadonlyArray<Skill>
  readonly highlighted: number
  readonly highlight: (index: number) => void
  readonly pick: (skill: Skill) => void
}

const NO_SKILLS: ReadonlyArray<Skill> = []

export const useSlashMenu = ({
  projectId,
  text,
  setText,
  textarea,
  disabled,
}: {
  readonly projectId: ProjectId | undefined
  readonly text: string
  readonly setText: (text: string) => void
  readonly textarea: RefObject<HTMLTextAreaElement | null>
  readonly disabled: boolean
}) => {
  const result = useAtomValue(extensionsAtom(projectId ?? null))
  const all =
    projectId !== undefined && AsyncResult.isSuccess(result) ? result.value.skills : NO_SKILLS
  const [dismissed, setDismissed] = useState<string>()
  const [highlight, setHighlight] = useState({ query: "", index: 0 })
  const query = disabled || dismissed === text ? undefined : slashQuery(text, text.length)
  const skills = query === undefined ? NO_SKILLS : rankSkills(all, query).slice(0, 40)
  const index =
    highlight.query === query ? Math.min(highlight.index, Math.max(0, skills.length - 1)) : 0

  const pick = (skill: Skill) => {
    const next = applySlashSkill(text, skill.invocation)
    setText(next.text)
    requestAnimationFrame(() => {
      textarea.current?.focus()
      textarea.current?.setSelectionRange(next.caret, next.caret)
    })
  }

  const menu: SlashMenuState | undefined =
    query === undefined || all.length === 0
      ? undefined
      : {
          skills,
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
    if (skills.length === 0) return false
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      const step = event.key === "ArrowDown" ? 1 : -1
      setHighlight({ query, index: (index + step + skills.length) % skills.length })
      return true
    }
    if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
      const skill = skills[index]
      if (skill === undefined) return false
      event.preventDefault()
      pick(skill)
      return true
    }
    return false
  }

  return { menu, onKeyDown }
}
