import type { ChatMessage, PromptTemplate, Skill } from "@humanity/contracts"
import { menuScore } from "@/features/extensions/prompt"

export const slashQuery = (text: string, caret: number): string | undefined => {
  if (!text.startsWith("/") || caret < 1) return undefined
  const typed = text.slice(1, caret)
  return /\s/.test(typed) ? undefined : typed
}

export const rankSkills = (skills: ReadonlyArray<Skill>, query: string): ReadonlyArray<Skill> =>
  skills
    .flatMap((skill) => {
      const name = skill.invocation.replace(/^\//, "")
      const score = Math.max(
        menuScore(name, [skill.description], query),
        menuScore(skill.name, [], query),
      )
      return score === 0 ? [] : [{ skill, score }]
    })
    .sort((a, b) => b.score - a.score || a.skill.name.localeCompare(b.skill.name))
    .map(({ skill }) => skill)

/** What the menu under a slash offers: the human's own templates, then the skills. */
export type SlashOption =
  | { readonly type: "template"; readonly template: PromptTemplate }
  | { readonly type: "skill"; readonly skill: Skill }

export const rankTemplates = (
  templates: ReadonlyArray<PromptTemplate>,
  query: string,
): ReadonlyArray<PromptTemplate> =>
  templates
    .map((template) => ({ template, score: menuScore(template.name, [template.text], query) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.template.name.localeCompare(b.template.name))
    .map(({ template }) => template)

export const slashOptions = (
  templates: ReadonlyArray<PromptTemplate>,
  skills: ReadonlyArray<Skill>,
  query: string,
): ReadonlyArray<SlashOption> => [
  ...rankTemplates(templates, query).map((template) => ({ type: "template" as const, template })),
  ...rankSkills(skills, query).map((skill) => ({ type: "skill" as const, skill })),
]

export const applySlashSkill = (
  text: string,
  invocation: string,
): { readonly text: string; readonly caret: number } => {
  const end = text.search(/\s|$/)
  const rest = text.slice(end).trimStart()
  const head = `${invocation} `
  return { text: `${head}${rest}`, caret: head.length }
}

export const promptHistory = (messages: ReadonlyArray<ChatMessage>): ReadonlyArray<string> => {
  const prompts: Array<string> = []
  for (const message of messages) {
    if (message.content._tag !== "user") continue
    const text = message.content.text.trim()
    if (text !== "" && prompts.at(-1) !== text) prompts.push(text)
  }
  return prompts
}

export const takesSuggestion = (event: {
  readonly key: string
  readonly shiftKey: boolean
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
  readonly isComposing: boolean
}): boolean =>
  event.key === "Tab" &&
  !event.shiftKey &&
  !event.ctrlKey &&
  !event.metaKey &&
  !event.altKey &&
  !event.isComposing

export type HistoryCursor = number | undefined

export interface Recalled {
  readonly cursor: HistoryCursor
  readonly text: string
  readonly total: number
}

export const stepHistory = (
  history: ReadonlyArray<string>,
  cursor: HistoryCursor,
  direction: "older" | "newer",
): { readonly cursor: HistoryCursor; readonly text: string } | undefined => {
  if (history.length === 0) return undefined
  if (direction === "older") {
    const next = cursor === undefined ? history.length - 1 : Math.max(0, cursor - 1)
    return { cursor: next, text: history[next] ?? "" }
  }
  if (cursor === undefined) return undefined
  const next = cursor + 1
  return next >= history.length
    ? { cursor: undefined, text: "" }
    : { cursor: next, text: history[next] ?? "" }
}
