import type { McpServer, Preset, PromptTemplate } from "@humanity/contracts"
import { type KeyboardEvent, type RefObject, useMemo, useState } from "react"
import { mcpMention } from "@/features/extensions/prompt"
import { openSettings } from "@/features/settings/settings"
import {
  applySlashText,
  mcpOptions,
  mcpQuery,
  type SlashOption,
  slashOptions,
  slashQuery,
} from "./composerKeys.ts"
import {
  CREATE_PRESET,
  SLASH_COMMANDS,
  type SlashCommand,
  type SlashCommandAction,
} from "./slashCommands.ts"

export interface SlashMenuState {
  readonly options: ReadonlyArray<SlashOption>
  readonly lists: "commands" | "servers"
  readonly highlighted: number
  readonly highlight: (index: number) => void
  readonly pick: (option: SlashOption) => void
}

const NO_COMMANDS: ReadonlyArray<SlashCommand> = []
const NO_OPTIONS: ReadonlyArray<SlashOption> = []

export const useSlashMenu = ({
  text,
  setText,
  textarea,
  disabled,
  templates,
  onTemplate,
  presets,
  onPreset,
  onCommandAction,
  servers,
  agentCommands = NO_COMMANDS,
  inThread = false,
}: {
  readonly text: string
  readonly setText: (text: string) => void
  readonly textarea: RefObject<HTMLTextAreaElement | null>
  readonly disabled: boolean
  readonly templates: ReadonlyArray<PromptTemplate>
  readonly onTemplate: (template: PromptTemplate) => void
  readonly presets?: ReadonlyArray<Preset> | undefined
  readonly onPreset?: ((preset: Preset) => void) | undefined
  readonly onCommandAction?: ((action: SlashCommandAction) => void) | undefined
  readonly servers: ReadonlyArray<McpServer>
  /** What the thread's own agent takes. */
  readonly agentCommands?: ReadonlyArray<SlashCommand> | undefined
  readonly inThread?: boolean | undefined
}) => {
  const availableCommands = useMemo(
    () => [
      ...SLASH_COMMANDS.filter(
        (command) =>
          (inThread || !command.threadOnly) &&
          (command.name !== CREATE_PRESET || presets?.length === 0),
      ),
      ...agentCommands,
    ],
    [inThread, presets, agentCommands],
  )
  const [dismissed, setDismissed] = useState<string>()
  const [highlight, setHighlight] = useState({ query: "", index: 0 })
  const closed = disabled || dismissed === text
  const serverQuery = closed ? undefined : mcpQuery(text)
  const query = closed ? undefined : (serverQuery ?? slashQuery(text, text.length))
  const options =
    query === undefined
      ? NO_OPTIONS
      : serverQuery !== undefined
        ? mcpOptions(servers, serverQuery)
        : slashOptions(availableCommands, templates, query, presets).slice(0, 40)
  const index =
    highlight.query === query ? Math.min(highlight.index, Math.max(0, options.length - 1)) : 0

  const pick = (option: SlashOption) => {
    if (option.type === "template") return onTemplate(option.template)
    const dropCommand = () => {
      setText(text.slice(text.search(/\s|$/)).trimStart())
      requestAnimationFrame(() => textarea.current?.focus())
    }
    if (option.type === "mcp-settings") {
      setText("")
      return openSettings("mcp")
    }
    if (option.type === "server") {
      const mention = `${mcpMention(option.server.name)} `
      setText(mention)
      requestAnimationFrame(() => {
        textarea.current?.focus()
        textarea.current?.setSelectionRange(mention.length, mention.length)
      })
      return
    }
    if (option.type === "preset") {
      dropCommand()
      return onPreset?.(option.preset)
    }
    const { run } = option.command
    if (run.kind === "action") {
      dropCommand()
      return onCommandAction?.(run.action)
    }
    const replacement = run.kind === "prefix" ? run.prefix : run.text
    const next = applySlashText(text, replacement)
    setText(next.text)
    requestAnimationFrame(() => {
      textarea.current?.focus()
      textarea.current?.setSelectionRange(next.caret, next.caret)
    })
  }

  const menu: SlashMenuState | undefined =
    query === undefined
      ? undefined
      : {
          options,
          lists: serverQuery === undefined ? "commands" : "servers",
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
