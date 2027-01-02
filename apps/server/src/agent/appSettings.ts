import {
  BrowserPreferences,
  ComposerPreferences,
  EditorPreferences,
  type SettingsPart,
  TerminalPreferences,
  ThreadPreferences,
  WorkflowPreferences,
  WritingPreferences,
} from "@humanity/contracts"
import { DateTime, Effect, Schema } from "effect"
import type { PreferencesService } from "../services/PreferencesService.ts"

export type SettingValues = Readonly<Record<string, unknown>>

export interface SettingsSource {
  readonly read: (part: SettingsPart) => Effect.Effect<SettingValues>
  readonly check: (part: SettingsPart, change: SettingValues) => Effect.Effect<void, string>
  readonly save: (part: SettingsPart, change: SettingValues) => Effect.Effect<void, string>
}

interface Part {
  readonly read: Effect.Effect<SettingValues>
  readonly write: (value: SettingValues) => Effect.Effect<Effect.Effect<unknown>, string>
}

const ThreadSettings = Schema.Struct({ archiveMerged: Schema.Boolean })

export const makeSettingsSource = (preferences: PreferencesService["Service"]): SettingsSource => {
  const part = <A extends object, I>(
    schema: Schema.Codec<A, I>,
    current: Effect.Effect<A>,
    save: (value: A) => Effect.Effect<unknown>,
    human: ReadonlyArray<keyof A & string> = [],
  ): Part => {
    const decode = Schema.decodeUnknownEffect(schema)
    const offered = (value: A): SettingValues =>
      Object.fromEntries(Object.entries(value).filter(([key]) => !human.some((own) => own === key)))
    return {
      read: Effect.map(current, offered),
      write: (change) =>
        Effect.gen(function* () {
          const now = yield* current
          const known = offered(now)
          const unknown = Object.keys(change).filter((key) => !Object.hasOwn(known, key))
          if (unknown.length > 0) {
            return yield* Effect.fail(
              `there is no setting ${unknown.join(", ")} to change here. There are: ${Object.keys(known).join(", ")}.`,
            )
          }
          const next = yield* decode({ ...now, ...change }).pipe(
            Effect.mapError((error) => error.message),
          )
          return save(next)
        }),
    }
  }

  const parts: Readonly<Record<SettingsPart, Part>> = {
    composer: part(ComposerPreferences, preferences.composer, preferences.setComposer),
    threads: part(
      ThreadSettings,
      Effect.map(preferences.threads, ({ archiveMergedSince }) => ({
        archiveMerged: archiveMergedSince !== null,
      })),
      ({ archiveMerged }) =>
        Effect.gen(function* () {
          const current = yield* preferences.threads
          if ((current.archiveMergedSince !== null) === archiveMerged) return
          const since = archiveMerged ? DateTime.formatIso(yield* DateTime.now) : null
          yield* preferences.setThreads(
            ThreadPreferences.make({ ...current, archiveMergedSince: since }),
          )
        }),
    ),
    editor: part(EditorPreferences, preferences.editor, preferences.setEditor, [
      "externalEditor",
      "externalEditorUrl",
    ]),
    terminal: part(TerminalPreferences, preferences.terminal, preferences.setTerminal, ["shell"]),
    browser: part(BrowserPreferences, preferences.browser, preferences.setBrowser),
    writing: part(WritingPreferences, preferences.writing, preferences.setWriting),
    workflow: part(WorkflowPreferences, preferences.workflow, preferences.setWorkflow),
  }

  return {
    read: (name) => parts[name].read,
    check: (name, change) => Effect.asVoid(parts[name].write(change)),
    save: (name, change) => Effect.asVoid(Effect.flatten(parts[name].write(change))),
  }
}
