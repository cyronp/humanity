import { Rpc, RpcGroup } from "effect/rpc"
import {
  BrowserPreferences,
  CliPathPreferences,
  ComposerPreferences,
  HistoryPreferences,
  PinnedDefaults,
  ThreadPreferences,
  ToolsPreferences,
  WritingPreferences,
} from "../domain/Preferences.ts"
import { EditorPreferences } from "../domain/Files.ts"
import { TerminalPreferences } from "../domain/Terminal.ts"
import { WorkflowPreferences } from "../domain/Workflow.ts"
import { CliPathNotFound } from "../Errors.ts"
import { SettingsBundle, SettingsImportReport } from "../domain/SettingsBundle.ts"

export const PreferencesRpcs = RpcGroup.make(
  Rpc.make("Preferences.getPinnedDefaults", {
    success: PinnedDefaults,
  }),
  Rpc.make("Preferences.setPinnedDefaults", {
    payload: { pinned: PinnedDefaults },
    success: PinnedDefaults,
  }),
  Rpc.make("Preferences.getHistory", {
    success: HistoryPreferences,
  }),
  Rpc.make("Preferences.setHistory", {
    payload: { history: HistoryPreferences },
    success: HistoryPreferences,
  }),
  Rpc.make("Preferences.getWorkflow", {
    success: WorkflowPreferences,
  }),
  Rpc.make("Preferences.setWorkflow", {
    payload: { workflow: WorkflowPreferences },
    success: WorkflowPreferences,
  }),
  Rpc.make("Preferences.getThreads", {
    success: ThreadPreferences,
  }),
  Rpc.make("Preferences.setThreads", {
    payload: { threads: ThreadPreferences },
    success: ThreadPreferences,
  }),
  Rpc.make("Preferences.getComposer", {
    success: ComposerPreferences,
  }),
  Rpc.make("Preferences.setComposer", {
    payload: { composer: ComposerPreferences },
    success: ComposerPreferences,
  }),
  Rpc.make("Preferences.getTerminal", {
    success: TerminalPreferences,
  }),
  Rpc.make("Preferences.setTerminal", {
    payload: { terminal: TerminalPreferences },
    success: TerminalPreferences,
  }),
  Rpc.make("Preferences.getEditor", {
    success: EditorPreferences,
  }),
  Rpc.make("Preferences.setEditor", {
    payload: { editor: EditorPreferences },
    success: EditorPreferences,
  }),
  Rpc.make("Preferences.getBrowser", {
    success: BrowserPreferences,
  }),
  Rpc.make("Preferences.setBrowser", {
    payload: { browser: BrowserPreferences },
    success: BrowserPreferences,
  }),
  Rpc.make("Preferences.getTools", {
    success: ToolsPreferences,
  }),
  Rpc.make("Preferences.setTools", {
    payload: { tools: ToolsPreferences },
    success: ToolsPreferences,
  }),
  Rpc.make("Preferences.getWriting", {
    success: WritingPreferences,
  }),
  Rpc.make("Preferences.setWriting", {
    payload: { writing: WritingPreferences },
    success: WritingPreferences,
  }),
  Rpc.make("Preferences.exportAll", {
    success: SettingsBundle,
  }),
  Rpc.make("Preferences.importAll", {
    payload: { bundle: SettingsBundle },
    success: SettingsImportReport,
  }),
  Rpc.make("Preferences.getCliPaths", {
    success: CliPathPreferences,
  }),
  Rpc.make("Preferences.setCliPaths", {
    payload: { paths: CliPathPreferences },
    success: CliPathPreferences,
    error: CliPathNotFound,
  }),
)
