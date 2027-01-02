import { Schema } from "effect"
import { McpServerName } from "./Extensions.ts"

export const PRESET_ICONS = [
  "shapes",
  "palette",
  "gamepad",
  "bug",
  "review",
  "flask",
  "server",
  "database",
  "phone",
  "globe",
  "terminal",
  "book",
  "chart",
  "shield",
  "rocket",
  "wrench",
] as const

export const PresetIcon = Schema.Literals(PRESET_ICONS)
export type PresetIcon = typeof PresetIcon.Type

export const DEFAULT_PRESET_ICON: PresetIcon = "shapes"

/** "first": the agent reads it before it starts. "optional": only when the task needs it. */
export const PresetSkillUse = Schema.Literals(["first", "optional"])
export type PresetSkillUse = typeof PresetSkillUse.Type

export const PresetSkill = Schema.Struct({
  name: Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/)),
  use: PresetSkillUse,
})
export type PresetSkill = typeof PresetSkill.Type

export const MAX_PRESETS = 100
export const MAX_PRESET_NAME = 40
export const MAX_PRESET_DESCRIPTION = 160
export const MAX_PRESET_INSTRUCTIONS = 4_000
export const MAX_PRESET_SKILLS = 30
export const MAX_PRESET_SERVERS = 20

export const PresetName = Schema.Trim.check(
  Schema.isPattern(new RegExp(`^[^\\r\\n]{1,${MAX_PRESET_NAME}}$`)),
)

export const PresetDraft = Schema.Struct({
  id: Schema.optional(Schema.String),
  name: PresetName,
  icon: PresetIcon,
  /** One line, for the human and for an agent that picks one. */
  description: Schema.Trim.check(
    Schema.isPattern(new RegExp(`^[^\\r\\n]{0,${MAX_PRESET_DESCRIPTION}}$`)),
  ),
  skills: Schema.Array(PresetSkill).check(Schema.isMaxLength(MAX_PRESET_SKILLS)),
  /** Servers of Humanity's own list, started in the preset's threads even when they are off. */
  mcpServers: Schema.Array(McpServerName).check(Schema.isMaxLength(MAX_PRESET_SERVERS)),
  instructions: Schema.Trim.check(Schema.isMaxLength(MAX_PRESET_INSTRUCTIONS)),
})
export type PresetDraft = typeof PresetDraft.Type

export const Preset = Schema.Struct({
  ...PresetDraft.fields,
  id: Schema.String,
  updatedAt: Schema.String,
})
export type Preset = typeof Preset.Type

/** What a thread shows of the preset it started with. */
export const ThreadPreset = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  icon: PresetIcon,
})
export type ThreadPreset = typeof ThreadPreset.Type

const sameName = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase()

export const findPreset = <P extends { readonly name: string }>(
  presets: ReadonlyArray<P>,
  name: string,
): P | undefined => presets.find((preset) => sameName(preset.name, name))

/** The servers a preset would start that are not on for every thread already. */
export const serversStartedBy = (
  preset: Pick<Preset, "mcpServers">,
  servers: ReadonlyArray<{
    readonly name: string
    readonly source: string
    readonly enabled: boolean
  }>,
): ReadonlyArray<string> =>
  preset.mcpServers.filter((name) =>
    servers.some(
      (server) => server.source === "humanity" && server.name === name && !server.enabled,
    ),
  )
