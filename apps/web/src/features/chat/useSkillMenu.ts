import type { ProjectId, Skill } from "@humanity/contracts"
import { type KeyboardEvent, type RefObject, useState } from "react"
import { useSkills } from "@/features/extensions/useServers"
import { applySkillMention, rankSkills, skillMentionToken, skillQuery } from "./composerKeys.ts"

export interface SkillMenuState {
  readonly skills: ReadonlyArray<Skill>
  readonly highlighted: number
  readonly highlight: (index: number) => void
  readonly pick: (skill: Skill) => void
}

const NO_SKILLS: ReadonlyArray<Skill> = []

export const useSkillMenu = ({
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
  const all = useSkills(projectId)
  const [caret, setCaret] = useState(text.length)
  const [dismissed, setDismissed] = useState<string>()
  const [highlight, setHighlight] = useState({ query: "", index: 0 })

  const activeCaret = Math.min(caret, text.length)
  const trigger = disabled || dismissed === text ? undefined : skillQuery(text, activeCaret)
  const skills = trigger === undefined ? NO_SKILLS : rankSkills(all, trigger.query).slice(0, 40)
  const index =
    highlight.query === (trigger?.query ?? "")
      ? Math.min(highlight.index, Math.max(0, skills.length - 1))
      : 0

  const pick = (skill: Skill) => {
    if (trigger === undefined) return
    const next = applySkillMention(text, trigger, skillMentionToken(skill))
    setText(next.text)
    setCaret(next.caret)
    setDismissed(undefined)
    requestAnimationFrame(() => {
      textarea.current?.focus()
      textarea.current?.setSelectionRange(next.caret, next.caret)
    })
  }

  const menu: SkillMenuState | undefined =
    trigger === undefined || all.length === 0
      ? undefined
      : {
          skills,
          highlighted: index,
          highlight: (next) => setHighlight({ query: trigger.query, index: next }),
          pick,
        }

  const syncCaret = (element: HTMLTextAreaElement) => {
    setCaret(element.selectionStart ?? element.value.length)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (menu === undefined || trigger === undefined) return false
    if (event.key === "Escape") {
      event.preventDefault()
      setDismissed(text)
      return true
    }
    if (skills.length === 0) return false
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      const step = event.key === "ArrowDown" ? 1 : -1
      setHighlight({
        query: trigger.query,
        index: (index + step + skills.length) % skills.length,
      })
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

  return { menu, onKeyDown, syncCaret }
}
