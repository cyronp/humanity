import {
  type Project,
  SETTINGS_BUNDLE_FORMAT,
  type SettingsBundle,
  type SettingsImportReport,
} from "@humanity/contracts"
import { Effect } from "effect"
import { resolve } from "node:path"
import type { PreferencesService } from "./PreferencesService.ts"
import type { ProjectService } from "./ProjectService.ts"

const samePath = (a: string, b: string) => {
  const normalize = (path: string) => {
    const resolved = resolve(path).replace(/[\\/]+$/, "")
    return process.platform === "win32" ? resolved.toLowerCase() : resolved
  }
  return normalize(a) === normalize(b)
}

export const exportSettings = (
  preferences: PreferencesService["Service"],
  projects: ProjectService["Service"],
): Effect.Effect<Omit<SettingsBundle, "browser">> =>
  Effect.gen(function* () {
    const listed = yield* projects.list
    return {
      format: SETTINGS_BUNDLE_FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      daemon: {
        pinnedDefaults: yield* preferences.pinnedDefaults,
        updates: yield* preferences.updates,
        history: yield* preferences.history,
        threads: yield* preferences.threads,
        composer: yield* preferences.composer,
        terminal: yield* preferences.terminal,
        editor: yield* preferences.editor,
        browser: yield* preferences.browser,
        tools: yield* preferences.tools,
        writing: yield* preferences.writing,
        workflow: yield* preferences.workflow,
        cliPaths: yield* preferences.cliPaths,
      },
      projects: listed.map((project) => ({
        name: project.name,
        localPath: project.localPath,
        githubFullName: project.githubFullName,
        gitlab: project.gitlab,
        defaultAutonomy: project.defaultAutonomy,
        settings: project.settings,
      })),
    } as const
  })

export const importSettings = (
  bundle: SettingsBundle,
  preferences: PreferencesService["Service"],
  projects: ProjectService["Service"],
  checkCliPaths: (
    paths: NonNullable<SettingsBundle["daemon"]["cliPaths"]>,
  ) => Effect.Effect<
    NonNullable<SettingsBundle["daemon"]["cliPaths"]>,
    { readonly message: string }
  >,
): Effect.Effect<SettingsImportReport> =>
  Effect.gen(function* () {
    const applied: Array<string> = []
    const skipped: Array<{ what: string; reason: string }> = []
    const projectsAdded: Array<string> = []
    const projectsUpdated: Array<string> = []
    const { daemon } = bundle

    const apply = <A>(label: string, value: A | undefined, set: (value: A) => Effect.Effect<A>) =>
      value === undefined ? Effect.void : Effect.as(set(value), void applied.push(label))

    yield* apply("Pinned defaults", daemon.pinnedDefaults, preferences.setPinnedDefaults)
    yield* apply("Updates", daemon.updates, preferences.setUpdates)
    yield* apply("History import", daemon.history, preferences.setHistory)
    yield* apply("Threads", daemon.threads, ({ archiveMergedSince, ...rest }) =>
      preferences.setThreads({
        ...rest,
        archiveMergedSince: archiveMergedSince === null ? null : new Date().toISOString(),
      }),
    )
    yield* apply("Composer", daemon.composer, preferences.setComposer)
    yield* apply("Terminal", daemon.terminal, preferences.setTerminal)
    yield* apply("Editor", daemon.editor, preferences.setEditor)
    yield* apply("Browser", daemon.browser, preferences.setBrowser)
    yield* apply("Agent tools", daemon.tools, preferences.setTools)
    yield* apply("Commits", daemon.writing, preferences.setWriting)
    yield* apply("Workflow", daemon.workflow, preferences.setWorkflow)
    if (daemon.cliPaths !== undefined) {
      yield* checkCliPaths(daemon.cliPaths).pipe(
        Effect.flatMap(preferences.setCliPaths),
        Effect.match({
          onSuccess: () => void applied.push("Provider CLI paths"),
          onFailure: (error) =>
            void skipped.push({ what: "Provider CLI paths", reason: error.message }),
        }),
      )
    }

    const existing = yield* projects.list
    const matching = (wanted: SettingsBundle["projects"][number]): Project | undefined =>
      existing.find((project) => samePath(project.localPath, wanted.localPath)) ??
      existing.find(
        (project) =>
          (wanted.githubFullName !== null &&
            project.githubFullName?.toLowerCase() === wanted.githubFullName.toLowerCase()) ||
          (wanted.gitlab !== null &&
            project.gitlab?.host === wanted.gitlab.host &&
            project.gitlab.fullPath.toLowerCase() === wanted.gitlab.fullPath.toLowerCase()),
      )

    for (const wanted of bundle.projects) {
      const found = matching(wanted)
      const project =
        found ??
        (yield* projects.addLocal(wanted.localPath).pipe(
          Effect.tap((added) => Effect.sync(() => projectsAdded.push(added.name))),
          Effect.catch((error) =>
            Effect.as(
              Effect.sync(() =>
                skipped.push({
                  what: `${wanted.name} (${wanted.localPath})`,
                  reason: `${error.message} Clone or add it, then import again.`,
                }),
              ),
              undefined,
            ),
          ),
        ))
      if (project === undefined) continue
      yield* projects
        .setSettings(project.id, {
          ...wanted.settings,
          trustRepositorySettings: project.settings.trustRepositorySettings,
          trustedRepoConfig: project.settings.trustedRepoConfig,
          // An import turns servers off, never on.
          mcpServers: {
            ...Object.fromEntries(
              Object.entries(wanted.settings.mcpServers).filter(([, on]) => !on),
            ),
            ...project.settings.mcpServers,
          },
          skills: { ...wanted.settings.skills, ...project.settings.skills },
          permissionRules: [
            ...wanted.settings.permissionRules.filter((rule) => rule.action !== "allow"),
            ...project.settings.permissionRules.filter((rule) => rule.action === "allow"),
          ],
        })
        .pipe(Effect.ignore)
      yield* projects.setDefaultAutonomy(project.id, wanted.defaultAutonomy).pipe(Effect.ignore)
      if (found !== undefined) projectsUpdated.push(found.name)
    }

    return { applied, skipped, projectsAdded, projectsUpdated }
  })
