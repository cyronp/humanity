import {
  type Extensions,
  plural,
  type Preset,
  type PresetIcon,
  type Project,
} from "@humanity/contracts"
import {
  BookOpen,
  Bug,
  ChartColumn,
  Database,
  FileSearch,
  FlaskConical,
  Gamepad2,
  Globe,
  type LucideIcon,
  Palette,
  Rocket,
  Server,
  Shapes,
  Shield,
  Smartphone,
  SquareTerminal,
  Wrench,
} from "lucide-react"

export const PRESET_ICON: Readonly<
  Record<PresetIcon, { readonly Icon: LucideIcon; readonly label: string }>
> = {
  shapes: { Icon: Shapes, label: "Shapes" },
  palette: { Icon: Palette, label: "Palette" },
  gamepad: { Icon: Gamepad2, label: "Gamepad" },
  bug: { Icon: Bug, label: "Bug" },
  review: { Icon: FileSearch, label: "Review" },
  flask: { Icon: FlaskConical, label: "Flask" },
  server: { Icon: Server, label: "Server" },
  database: { Icon: Database, label: "Database" },
  phone: { Icon: Smartphone, label: "Phone" },
  globe: { Icon: Globe, label: "Globe" },
  terminal: { Icon: SquareTerminal, label: "Terminal" },
  book: { Icon: BookOpen, label: "Book" },
  chart: { Icon: ChartColumn, label: "Chart" },
  shield: { Icon: Shield, label: "Shield" },
  rocket: { Icon: Rocket, label: "Rocket" },
  wrench: { Icon: Wrench, label: "Wrench" },
}

export interface Choice {
  readonly name: string
  readonly detail: string
}

export interface Choices {
  readonly skills: ReadonlyArray<Choice>
  readonly servers: ReadonlyArray<Choice>
  /** Whether everything was read, so a name that is not here is gone. */
  readonly complete: boolean
  readonly failed: boolean
}

const byName = (choices: Iterable<Choice>): ReadonlyArray<Choice> =>
  [...choices].sort((a, b) => a.name.localeCompare(b.name))

export const choicesOf = (
  places: ReadonlyArray<{
    readonly place: string | undefined
    readonly extensions: Extensions
  }>,
  { complete, failed }: Pick<Choices, "complete" | "failed">,
): Choices => {
  const skills = new Map<string, Choice>()
  const servers = new Map<string, Choice>()
  for (const { place, extensions } of places) {
    for (const { name, description, source } of extensions.skills) {
      if (skills.has(name)) continue
      const where = source === "project" && place !== undefined ? `Only in ${place}. ` : ""
      skills.set(name, { name, detail: `${where}${description}` })
    }
    for (const { name, source, enabled } of extensions.mcpServers) {
      if (source !== "humanity" || servers.has(name)) continue
      servers.set(name, {
        name,
        detail: enabled ? "On in every thread" : "Off in other threads",
      })
    }
  }
  return { skills: byName(skills.values()), servers: byName(servers.values()), complete, failed }
}

const gone = (names: ReadonlyArray<string>, choices: ReadonlyArray<Choice>) =>
  names.filter((name) => !choices.some((choice) => choice.name === name))

export const missingFrom = (
  preset: Pick<Preset, "skills" | "mcpServers">,
  choices: Choices,
): ReadonlyArray<string> =>
  choices.complete
    ? [
        ...gone(
          preset.skills.map((skill) => skill.name),
          choices.skills,
        ),
        ...gone(preset.mcpServers, choices.servers),
      ]
    : []

export const presetContents = (preset: Pick<Preset, "skills" | "mcpServers">): string => {
  const parts = [
    ...(preset.skills.length === 0 ? [] : [plural(preset.skills.length, "skill")]),
    ...(preset.mcpServers.length === 0 ? [] : [plural(preset.mcpServers.length, "MCP server")]),
  ]
  return parts.length === 0 ? "Instructions only" : parts.join(", ")
}

/** The preset a new thread shows: the human's pick, else the project's own. Null picks none. */
export const startingPreset = (
  presets: ReadonlyArray<Preset>,
  picked: string | null | undefined,
  project: Project,
): Preset | undefined => {
  const id = picked === undefined ? project.settings.defaultPresetId : picked
  return presets.find((preset) => preset.id === id)
}
