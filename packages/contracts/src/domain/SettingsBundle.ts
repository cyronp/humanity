import { Schema } from "effect"
import { EditorPreferences } from "./Files.ts"
import { Autonomy } from "./Policy.ts"
import {
  BrowserPreferences,
  CliPathPreferences,
  ComposerPreferences,
  HistoryPreferences,
  PinnedDefaults,
  ThreadPreferences,
  ToolsPreferences,
  WritingPreferences,
} from "./Preferences.ts"
import { StoredProjectSettings } from "./Project.ts"
import { TerminalPreferences } from "./Terminal.ts"
import { UpdatePreferences } from "./Updates.ts"
import { WorkflowPreferences } from "./Workflow.ts"

export const SETTINGS_BUNDLE_FORMAT = "humanity-settings"

export const BROWSER_SETTING_KEYS: ReadonlyArray<string> = [
  "humanity.preferences",
  "humanity.theme",
  "humanity.colorTheme",
  "humanity.threadFilter",
  "humanity.favoriteModels",
  "humanity.usage.range",
  "humanity.key-hint-sends",
  "humanity.rail",
  "humanity.files-tree",
  "humanity.sidebarWidth",
  "humanity.panelWidth",
  "humanity.terminalHeight",
  "humanity.files-tree-width",
]

export const DaemonSettings = Schema.Struct({
  pinnedDefaults: Schema.optional(PinnedDefaults),
  updates: Schema.optional(UpdatePreferences),
  history: Schema.optional(HistoryPreferences),
  threads: Schema.optional(ThreadPreferences),
  composer: Schema.optional(ComposerPreferences),
  terminal: Schema.optional(TerminalPreferences),
  editor: Schema.optional(EditorPreferences),
  browser: Schema.optional(BrowserPreferences),
  tools: Schema.optional(ToolsPreferences),
  writing: Schema.optional(WritingPreferences),
  workflow: Schema.optional(WorkflowPreferences),
  cliPaths: Schema.optional(CliPathPreferences),
})
export type DaemonSettings = typeof DaemonSettings.Type

export const ProjectBundle = Schema.Struct({
  name: Schema.String,
  localPath: Schema.String,
  githubFullName: Schema.NullOr(Schema.String),
  gitlab: Schema.NullOr(Schema.Struct({ host: Schema.String, fullPath: Schema.String })),
  defaultAutonomy: Schema.NullOr(Autonomy),
  settings: StoredProjectSettings,
})
export type ProjectBundle = typeof ProjectBundle.Type

export const SettingsBundle = Schema.Struct({
  format: Schema.Literal(SETTINGS_BUNDLE_FORMAT),
  version: Schema.Literal(1),
  exportedAt: Schema.String,
  daemon: DaemonSettings,
  projects: Schema.Array(ProjectBundle),
  browser: Schema.Record(Schema.String, Schema.String),
})
export type SettingsBundle = typeof SettingsBundle.Type

export const SettingsImportReport = Schema.Struct({
  applied: Schema.Array(Schema.String),
  skipped: Schema.Array(Schema.Struct({ what: Schema.String, reason: Schema.String })),
  projectsAdded: Schema.Array(Schema.String),
  projectsUpdated: Schema.Array(Schema.String),
})
export type SettingsImportReport = typeof SettingsImportReport.Type
