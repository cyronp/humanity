import {
  type BuiltInProvider,
  type CliPathPreferences,
  CliPathNotFound,
  PreferencesRpcs,
} from "@humanity/contracts"
import { Effect, FileSystem } from "effect"
import { HistoryImport } from "../services/HistoryImport.ts"
import { PreferencesService } from "../services/PreferencesService.ts"
import { ProjectService } from "../services/ProjectService.ts"
import { exportSettings, importSettings } from "../services/settingsBundle.ts"

export const PreferencesHandlers = PreferencesRpcs.toLayer(
  Effect.gen(function* () {
    const preferences = yield* PreferencesService
    const imports = yield* HistoryImport
    const fs = yield* FileSystem.FileSystem
    const projects = yield* ProjectService

    const checkCliPaths = (paths: CliPathPreferences) =>
      Effect.forEach(Object.keys(paths) as Array<BuiltInProvider>, (provider) =>
        Effect.gen(function* () {
          const path = paths[provider]?.trim() ?? ""
          if (path === "") return [provider, null] as const
          const info = yield* fs.stat(path).pipe(Effect.option)
          if (info._tag === "None" || info.value.type !== "File") {
            return yield* new CliPathNotFound({ path })
          }
          return [provider, path] as const
        }),
      ).pipe(Effect.map((entries) => Object.fromEntries(entries) as CliPathPreferences))
    return PreferencesRpcs.of({
      "Preferences.getPinnedDefaults": () => preferences.pinnedDefaults,
      "Preferences.setPinnedDefaults": ({ pinned }) => preferences.setPinnedDefaults(pinned),
      "Preferences.getHistory": () => preferences.history,
      "Preferences.setHistory": ({ history }) =>
        Effect.tap(preferences.setHistory(history), (saved) =>
          saved.importFromCli ? imports.syncAllInBackground : Effect.void,
        ),
      "Preferences.getThreads": () => preferences.threads,
      "Preferences.setThreads": ({ threads }) => preferences.setThreads(threads),
      "Preferences.getComposer": () => preferences.composer,
      "Preferences.setComposer": ({ composer }) => preferences.setComposer(composer),
      "Preferences.getTerminal": () => preferences.terminal,
      "Preferences.setTerminal": ({ terminal }) => preferences.setTerminal(terminal),
      "Preferences.getEditor": () => preferences.editor,
      "Preferences.setEditor": ({ editor }) => preferences.setEditor(editor),
      "Preferences.getBrowser": () => preferences.browser,
      "Preferences.setBrowser": ({ browser }) => preferences.setBrowser(browser),
      "Preferences.getTools": () => preferences.tools,
      "Preferences.setTools": ({ tools }) => preferences.setTools(tools),
      "Preferences.getWorkflow": () => preferences.workflow,
      "Preferences.setWorkflow": ({ workflow }) => preferences.setWorkflow(workflow),
      "Preferences.getWriting": () => preferences.writing,
      "Preferences.setWriting": ({ writing }) => preferences.setWriting(writing),
      "Preferences.exportAll": () =>
        Effect.map(exportSettings(preferences, projects), (bundle) => ({ ...bundle, browser: {} })),
      "Preferences.importAll": ({ bundle }) =>
        importSettings(bundle, preferences, projects, checkCliPaths),
      "Preferences.getCliPaths": () => preferences.cliPaths,
      "Preferences.setCliPaths": ({ paths }) =>
        Effect.flatMap(checkCliPaths(paths), preferences.setCliPaths),
    })
  }),
)
