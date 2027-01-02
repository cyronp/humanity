import {
  type ChatMessage,
  isFromHuman,
  type McpServer,
  type Preset,
  type PromptTemplate,
  type Skill,
} from "@humanity/contracts"
import { describeTransport, menuScore } from "@/features/extensions/prompt"
import { rankSlashCommands, type SlashCommand } from "./slashCommands.ts"

export const slashQuery = (text: string, caret: number): string | undefined => {
  if (!text.startsWith("/") || caret < 1) return undefined
  const typed = text.slice(1, caret)
  return /\s/.test(typed) ? undefined : typed
}

export interface SkillTrigger {
  readonly query: string
  readonly start: number
  readonly end: number
}

// Currency amounts like `$5`, `$9.99`, `$10k`, `$1,000+`, `$20/month`, `$5-10` are prose, not skills.
const CURRENCY_QUERY =
  /^\d[\d,._]*(?:[kKmMbBtT]n?)?(?:[-–]\$?(?:\d[\d,._]*(?:[kKmMbBtT]n?)?)?)?(?:\+|%)?(?:\/\$?\d*[a-zA-Z]*)*[.,;:!?)]*$/

export const skillQuery = (text: string, caret: number): SkillTrigger | undefined => {
  const clamped = Math.max(0, Math.min(text.length, caret))
  let start = clamped
  while (start > 0 && !/\s/.test(text[start - 1] ?? "")) {
    start -= 1
  }
  const token = text.slice(start, clamped)
  if (!token.startsWith("$")) return undefined
  const query = token.slice(1)
  if (query !== "" && CURRENCY_QUERY.test(query)) return undefined
  if (/[^A-Za-z0-9._:-]/.test(query)) return undefined
  return { query, start, end: clamped }
}

export const skillMentionToken = (skill: Pick<Skill, "name">): string => `$${skill.name}`

export const applySkillMention = (
  text: string,
  trigger: SkillTrigger,
  token: string,
): { readonly text: string; readonly caret: number } => {
  const before = text.slice(0, trigger.start)
  const afterStart = text[trigger.end] === " " ? trigger.end + 1 : trigger.end
  const after = text.slice(afterStart)
  const inserted = `${token} `
  return {
    text: `${before}${inserted}${after}`,
    caret: before.length + inserted.length,
  }
}

export const rankSkills = (skills: ReadonlyArray<Skill>, query: string): ReadonlyArray<Skill> =>
  skills
    .flatMap((skill) => {
      const name = skill.invocation.replace(/^[/|$]/, "")
      const score = Math.max(
        menuScore(skill.name, [skill.description, name], query),
        menuScore(name, [], query),
      )
      return score === 0 ? [] : [{ skill, score }]
    })
    .sort((a, b) => b.score - a.score || a.skill.name.localeCompare(b.skill.name))
    .map(({ skill }) => skill)

/** What the menu under `/` offers: built-in developer commands and saved templates. */
export type SlashOption =
  | { readonly type: "command"; readonly command: SlashCommand }
  | { readonly type: "template"; readonly template: PromptTemplate }
  | { readonly type: "preset"; readonly preset: Preset }
  | { readonly type: "server"; readonly server: McpServer }
  | { readonly type: "mcp-settings" }

/** What is looked for under `/mcp`. */
export const mcpQuery = (text: string): string | undefined => /^\/mcp\s+(\S*)$/.exec(text)?.[1]

/** The servers the agent has, and the way to change them. */
export const mcpOptions = (
  servers: ReadonlyArray<McpServer>,
  query: string,
): ReadonlyArray<SlashOption> => [
  ...servers
    .map((server) => ({
      server,
      score: menuScore(server.name, [describeTransport(server.transport)], query),
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.server.name.localeCompare(b.server.name))
    .map(({ server }) => ({ type: "server" as const, server })),
  ...(menuScore("manage servers", ["settings"], query) > 0
    ? [{ type: "mcp-settings" as const }]
    : []),
]

/** Every preset under its name, and all of them under "preset". */
export const rankPresets = (presets: ReadonlyArray<Preset>, query: string): ReadonlyArray<Preset> =>
  presets
    .map((preset) => ({
      preset,
      score: menuScore(preset.name, ["preset", preset.description], query),
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.preset.name.localeCompare(b.preset.name))
    .map(({ preset }) => preset)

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
  commands: ReadonlyArray<SlashCommand>,
  templates: ReadonlyArray<PromptTemplate>,
  query: string,
  presets: ReadonlyArray<Preset> = [],
): ReadonlyArray<SlashOption> => [
  ...rankSlashCommands(commands, query).map((command) => ({ type: "command" as const, command })),
  ...rankPresets(presets, query).map((preset) => ({ type: "preset" as const, preset })),
  ...rankTemplates(templates, query).map((template) => ({ type: "template" as const, template })),
]

export const applySlashText = (
  text: string,
  replacement: string,
): { readonly text: string; readonly caret: number } => {
  const end = text.search(/\s|$/)
  const rest = text.slice(end).trimStart()
  const head = replacement
  const next = rest === "" ? head : `${head}${rest}`
  return { text: next, caret: head.length }
}

export const applySlashSkill = (
  text: string,
  invocation: string,
): { readonly text: string; readonly caret: number } => applySlashText(text, `${invocation} `)

export const promptHistory = (messages: ReadonlyArray<ChatMessage>): ReadonlyArray<string> => {
  const prompts: Array<string> = []
  for (const message of messages) {
    if (message.content._tag !== "user" || !isFromHuman(message.content)) continue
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
