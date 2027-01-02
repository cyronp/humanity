import {
  type AgentProvider,
  ExtensionInvalid,
  ExtensionNotFound,
  type Extensions,
  HUMANITY_PLUGIN_NAME,
  type McpServer,
  type McpServerCheck,
  mcpServerIsOn,
  mcpServerNameProblem,
  type McpTransportInput,
  type Skill,
  type SkillInput,
} from "@humanity/contracts"
import { Context, Effect, FileSystem, Layer, Ref, Semaphore } from "effect"
import { ChildProcessSpawner } from "effect/process"
import { join } from "node:path"
import { isDeepStrictEqual } from "node:util"
import type { AgentExtensions } from "../agent/AgentRunner.ts"
import {
  agentMcpServers,
  type AgentMcpServers,
  type McpConfig,
  mcpConfigFromInput,
  mcpServerProblem,
  mcpServerView,
  parseMcpImport,
  readMcpServers,
  toAgentMcpServer,
  toRemoteMcpServer,
  writeMcpConfig,
} from "../extensions/mcpConfig.ts"
import { discoverAgentMcpServers } from "../extensions/agentMcpDiscovery.ts"
import {
  claudeDir,
  CliHomes,
  enabledClaudePlugins,
  type FoundSkill,
  humanitySkillRoot,
  MAX_DESCRIPTION,
  nativeProviders,
  oneLine,
  projectSkillRoots,
  type ServedSkill,
  servedSkills,
  skillInvocation,
  type SkillRoot,
  skillName,
  userSkillRoots,
} from "../extensions/skillCatalog.ts"
import { parseSkillFile, renderSkillFile } from "../extensions/skillFile.ts"
import { checkMcpServer as checkServer } from "../mcp/mcpCheck.ts"
import { McpSignIn, type McpUpstream } from "../mcp/McpSignIn.ts"
import { isInsideDir } from "../paths.ts"
import { ServerConfig } from "../ServerConfig.ts"

export interface AgentExtensionsSnapshot extends AgentExtensions, AgentMcpServers {
  readonly version: number
  /** Those of the servers Humanity is signed in to, which the agent reaches through it. */
  readonly upstreams: ReadonlyArray<McpUpstream>
}

interface McpFile {
  readonly servers: ReadonlyArray<readonly [string, McpConfig]>
  readonly disabled: ReadonlySet<string>
}

const SKILL_FILE = "SKILL.md"

export class ExtensionsService extends Context.Service<
  ExtensionsService,
  {
    /** A repository's own servers are on only once its project trusts them. */
    readonly list: (projectPath: string | undefined, trusted?: boolean) => Effect.Effect<Extensions>
    readonly saveMcpServer: (
      previousName: string | null,
      name: string,
      transport: McpTransportInput,
    ) => Effect.Effect<McpServer, ExtensionInvalid | ExtensionNotFound>
    readonly importMcpServers: (
      json: string,
    ) => Effect.Effect<ReadonlyArray<McpServer>, ExtensionInvalid>
    readonly setMcpServerEnabled: (
      name: string,
      enabled: boolean,
    ) => Effect.Effect<McpServer, ExtensionNotFound>
    readonly removeMcpServer: (name: string) => Effect.Effect<void, ExtensionNotFound>
    readonly saveSkill: (
      previousName: string | null,
      skill: SkillInput,
    ) => Effect.Effect<Skill, ExtensionInvalid | ExtensionNotFound>
    readonly removeSkill: (name: string) => Effect.Effect<void, ExtensionNotFound>
    /** `alsoOn` names servers this agent gets even while they are turned off. */
    readonly forAgent: (
      alsoOn?: ReadonlyArray<string>,
      inProject?: Readonly<Record<string, boolean>>,
    ) => Effect.Effect<AgentExtensionsSnapshot>
    readonly skillNames: (cwd: string) => Effect.Effect<ReadonlySet<string>>
    /** `off` names the servers of the file the agent must not start. */
    readonly projectMcpServers: (
      folder: string,
      inProject: Readonly<Record<string, boolean>>,
    ) => Effect.Effect<AgentMcpServers & { readonly off: ReadonlyArray<string> }>
    readonly checkMcpServer: (name: string) => Effect.Effect<McpServerCheck, ExtensionNotFound>
    readonly signInMcpServer: (
      name: string,
    ) => Effect.Effect<string, ExtensionInvalid | ExtensionNotFound>
    readonly signOutMcpServer: (name: string) => Effect.Effect<void, ExtensionNotFound>
    readonly skillsForThread: (thread: {
      readonly provider: AgentProvider
      readonly onDefaultLogin: boolean
      readonly cwd: string
    }) => Effect.Effect<ReadonlyArray<ServedSkill>>
  }
>()("humanity/ExtensionsService") {
  static readonly layer = Layer.effect(
    ExtensionsService,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const config = yield* ServerConfig
      const signIns = yield* McpSignIn
      const skillsDir = join(config.pluginDir, "skills")
      const writeLock = yield* Semaphore.make(1)
      const version = yield* Ref.make(0)

      yield* fs.makeDirectory(join(config.pluginDir, ".claude-plugin"), { recursive: true })
      yield* fs.makeDirectory(skillsDir, { recursive: true })
      yield* fs.writeFileString(
        join(config.pluginDir, ".claude-plugin", "plugin.json"),
        `${JSON.stringify(
          {
            name: HUMANITY_PLUGIN_NAME,
            version: "1.0.0",
            description: "Skills added in Humanity's settings.",
          },
          null,
          2,
        )}\n`,
      )

      const readJson = (path: string) =>
        fs.readFileString(path).pipe(
          Effect.map((text): unknown => JSON.parse(text.replace(/^\uFEFF/, ""))),
          Effect.catch(() => Effect.succeed(undefined)),
          Effect.catchDefect(() => Effect.succeed(undefined)),
        )

      const readMcpFile = Effect.gen(function* () {
        const document = yield* readJson(config.mcpConfigPath)
        const disabled =
          typeof document === "object" &&
          document !== null &&
          "disabled" in document &&
          Array.isArray(document.disabled)
            ? document.disabled.filter((name): name is string => typeof name === "string")
            : []
        return { servers: readMcpServers(document), disabled: new Set(disabled) } satisfies McpFile
      })

      const writeMcpFile = (file: McpFile) =>
        fs
          .writeFileString(
            config.mcpConfigPath,
            `${JSON.stringify(
              {
                mcpServers: Object.fromEntries(
                  file.servers.map(([name, server]) => [name, writeMcpConfig(server)]),
                ),
                disabled: [...file.disabled].filter((name) =>
                  file.servers.some(([server]) => server === name),
                ),
              },
              null,
              2,
            )}\n`,
            { mode: 0o600 },
          )
          .pipe(Effect.orDie, Effect.andThen(Ref.update(version, (n) => n + 1)))

      /** A server with a key of its own is left with it. */
      const signInTarget = (name: string, server: McpConfig): McpUpstream | undefined => {
        if (server._tag !== "http") return undefined
        const { url, headers } = toRemoteMcpServer(server, process.env)
        return Object.keys(headers).some((header) => header.toLowerCase() === "authorization")
          ? undefined
          : { name, url, headers }
      }

      const signedInTo = (name: string, server: McpConfig) => {
        const target = signInTarget(name, server)
        return target === undefined
          ? Effect.succeed(undefined)
          : Effect.map(signIns.signedIn(target), (signedIn) => (signedIn ? target : undefined))
      }

      const humanityServers = Effect.flatMap(readMcpFile, (file) =>
        Effect.forEach(file.servers, ([name, server]) =>
          Effect.map(signedInTo(name, server), (upstream) => ({
            ...mcpServerView(name, server, "humanity", !file.disabled.has(name)),
            ...(upstream === undefined ? {} : { signedIn: true }),
          })),
        ),
      )

      const projectServers = (projectPath: string, trusted: boolean) =>
        Effect.map(readJson(join(projectPath, ".mcp.json")), (document) =>
          readMcpServers(document).map(([name, server]) =>
            mcpServerView(name, server, "project", trusted),
          ),
        )

      const homes = yield* CliHomes
      const humanityRoot = humanitySkillRoot(config.pluginDir)

      const readRoot = (root: SkillRoot) =>
        Effect.gen(function* () {
          const folders = yield* fs
            .readDirectory(root.dir)
            .pipe(Effect.catch(() => Effect.succeed<ReadonlyArray<string>>([])))
          const skills = yield* Effect.forEach(
            folders.filter((folder) => !folder.startsWith(".")).sort(),
            (folder) =>
              fs.readFileString(join(root.dir, folder, SKILL_FILE)).pipe(
                Effect.map((text): Array<FoundSkill & { readonly body: string }> => {
                  const file = parseSkillFile(text)
                  const name = root.source === "humanity" ? folder : skillName(folder, file.name)
                  if (name === undefined) return []
                  return [
                    {
                      name,
                      description: oneLine(file.description ?? "", MAX_DESCRIPTION),
                      dir: join(root.dir, folder),
                      root,
                      body: file.body,
                    },
                  ]
                }),
                Effect.catch(() => Effect.succeed([])),
              ),
          )
          return skills.flat()
        })

      const claudePlugins = Effect.gen(function* () {
        const dir = claudeDir(homes)
        const [settings, installed] = yield* Effect.all([
          readJson(join(dir, "settings.json")),
          readJson(join(dir, "plugins", "installed_plugins.json")),
        ])
        return enabledClaudePlugins(settings, installed)
      })

      const roots = (projectPath: string | undefined) =>
        Effect.map(claudePlugins, (plugins): ReadonlyArray<SkillRoot> => [
          humanityRoot,
          ...(projectPath === undefined ? [] : projectSkillRoots(projectPath)),
          ...userSkillRoots(homes, plugins),
        ])

      const findSkills = (projectPath: string | undefined) =>
        Effect.flatMap(roots(projectPath), (all) =>
          Effect.map(Effect.forEach(all, readRoot, { concurrency: "unbounded" }), (found) =>
            found.flat(),
          ),
        )

      const skillView = (skill: FoundSkill & { readonly body: string }): Skill => {
        const own = skill.root.source === "humanity"
        return {
          name: skill.name,
          description: skill.description,
          source: skill.root.source,
          invocation: skillInvocation(skill.name, skill.root),
          instructions: own ? skill.body : null,
          location: skill.root.location,
          nativeTo: nativeProviders(skill.root),
        }
      }

      const list = (projectPath: string | undefined, trusted = false) =>
        Effect.gen(function* () {
          const [ownServers, repoServers, discoveredMcpServers, skills] = yield* Effect.all(
            [
              humanityServers,
              projectPath === undefined ? Effect.succeed([]) : projectServers(projectPath, trusted),
              discoverAgentMcpServers(fs, homes),
              findSkills(projectPath),
            ],
            { concurrency: "unbounded" },
          )
          return {
            mcpServers: [...ownServers, ...repoServers],
            discoveredMcpServers,
            skills: skills.map(skillView),
          } satisfies Extensions
        }).pipe(Effect.withSpan("ExtensionsService.list"))

      const skillsForThread = (thread: {
        readonly provider: AgentProvider
        readonly onDefaultLogin: boolean
        readonly cwd: string
      }) =>
        Effect.map(findSkills(thread.cwd), (found) =>
          servedSkills(found, thread.provider, thread.onDefaultLogin),
        ).pipe(Effect.withSpan("ExtensionsService.skillsForThread"))

      const skillNames = (cwd: string) =>
        Effect.map(
          findSkills(cwd),
          (found): ReadonlySet<string> => new Set(found.map((skill) => skill.name)),
        )

      const findServer = (file: McpFile, name: string) =>
        file.servers.find(([server]) => server === name)?.[1]

      const saveMcpServer = (
        previousName: string | null,
        name: string,
        transport: McpTransportInput,
      ) =>
        writeLock
          .withPermits(1)(
            Effect.gen(function* () {
              const file = yield* readMcpFile
              const previous = previousName === null ? undefined : findServer(file, previousName)
              if (previousName !== null && previous === undefined) {
                return yield* new ExtensionNotFound({ kind: "mcp", name: previousName })
              }
              const badName = mcpServerNameProblem(name)
              if (badName !== undefined) return yield* new ExtensionInvalid({ reason: badName })
              if (name !== previousName && findServer(file, name) !== undefined) {
                return yield* new ExtensionInvalid({
                  reason: `An MCP server named "${name}" already exists. Pick another name.`,
                })
              }
              const built = mcpConfigFromInput(transport, previous)
              if ("error" in built) return yield* new ExtensionInvalid({ reason: built.error })
              const disabled = new Set(file.disabled)
              const wasDisabled = previousName !== null && disabled.delete(previousName)
              if (wasDisabled) disabled.add(name)
              const servers =
                previousName === null
                  ? [...file.servers, [name, built.config] as const]
                  : file.servers.map((entry) =>
                      entry[0] === previousName ? ([name, built.config] as const) : entry,
                    )
              yield* writeMcpFile({ servers, disabled })
              const from =
                previousName === null || previous === undefined
                  ? undefined
                  : signInTarget(previousName, previous)
              const to = signInTarget(name, built.config)
              if (from !== undefined && to === undefined) yield* signIns.signOut(from)
              if (from !== undefined && to !== undefined && !isDeepStrictEqual(from, to)) {
                yield* signIns.rename(from, to)
              }
              return mcpServerView(name, built.config, "humanity", !wasDisabled)
            }),
          )
          .pipe(Effect.withSpan("ExtensionsService.saveMcpServer"))

      const importMcpServers = (json: string) =>
        writeLock
          .withPermits(1)(
            Effect.gen(function* () {
              const parsed = parseMcpImport(json)
              if ("error" in parsed) return yield* new ExtensionInvalid({ reason: parsed.error })
              const file = yield* readMcpFile
              const taken = parsed.servers
                .map(([name]) => name)
                .filter((name) => findServer(file, name) !== undefined)
              if (taken.length > 0) {
                return yield* new ExtensionInvalid({
                  reason: `Already added: ${taken.join(", ")}. Remove or rename ${taken.length === 1 ? "it" : "them"} first.`,
                })
              }
              yield* writeMcpFile({
                servers: [...file.servers, ...parsed.servers],
                disabled: file.disabled,
              })
              return parsed.servers.map(([name, server]) =>
                mcpServerView(name, server, "humanity", true),
              )
            }),
          )
          .pipe(Effect.withSpan("ExtensionsService.importMcpServers"))

      const setMcpServerEnabled = (name: string, enabled: boolean) =>
        writeLock.withPermits(1)(
          Effect.gen(function* () {
            const file = yield* readMcpFile
            const server = findServer(file, name)
            if (server === undefined) return yield* new ExtensionNotFound({ kind: "mcp", name })
            const disabled = new Set(file.disabled)
            if (enabled) disabled.delete(name)
            else disabled.add(name)
            yield* writeMcpFile({ servers: file.servers, disabled })
            return mcpServerView(name, server, "humanity", enabled)
          }),
        )

      const removeMcpServer = (name: string) =>
        writeLock.withPermits(1)(
          Effect.gen(function* () {
            const file = yield* readMcpFile
            const server = findServer(file, name)
            if (server === undefined) return yield* new ExtensionNotFound({ kind: "mcp", name })
            const target = signInTarget(name, server)
            if (target !== undefined) yield* signIns.signOut(target)
            yield* writeMcpFile({
              servers: file.servers.filter(([server]) => server !== name),
              disabled: file.disabled,
            })
          }),
        )

      const skillDir = (name: string) =>
        Effect.gen(function* () {
          const dir = join(skillsDir, name)
          if (!isInsideDir(skillsDir, dir)) {
            return yield* Effect.die(`refusing a skill folder outside ${skillsDir}: ${dir}`)
          }
          return dir
        })

      const skillExists = (name: string) =>
        Effect.flatMap(skillDir(name), (dir) =>
          fs.exists(join(dir, SKILL_FILE)).pipe(Effect.orElseSucceed(() => false)),
        )

      const saveSkill = (previousName: string | null, skill: SkillInput) =>
        writeLock
          .withPermits(1)(
            Effect.gen(function* () {
              if (previousName !== null && !(yield* skillExists(previousName))) {
                return yield* new ExtensionNotFound({ kind: "skill", name: previousName })
              }
              if (skill.name !== previousName && (yield* skillExists(skill.name))) {
                return yield* new ExtensionInvalid({
                  reason: `A skill named "${skill.name}" already exists. Pick another name.`,
                })
              }
              const description = skill.description.trim()
              if (description === "") {
                return yield* new ExtensionInvalid({
                  reason:
                    "Describe what the skill does and when to use it; the agent picks skills by it.",
                })
              }
              const dir = yield* skillDir(skill.name)
              if (previousName !== null && previousName !== skill.name) {
                yield* fs.rename(yield* skillDir(previousName), dir).pipe(Effect.orDie)
              }
              yield* fs.makeDirectory(dir, { recursive: true }).pipe(Effect.orDie)
              const instructions = skill.instructions.trim()
              yield* fs
                .writeFileString(
                  join(dir, SKILL_FILE),
                  renderSkillFile({ name: skill.name, description, instructions }),
                )
                .pipe(Effect.orDie)
              yield* Ref.update(version, (n) => n + 1)
              return {
                name: skill.name,
                description,
                source: "humanity",
                invocation: `/${HUMANITY_PLUGIN_NAME}:${skill.name}`,
                instructions: instructions === "" ? "" : `${instructions}\n`,
                location: humanityRoot.location,
                nativeTo: nativeProviders(humanityRoot),
              } satisfies Skill
            }),
          )
          .pipe(Effect.withSpan("ExtensionsService.saveSkill"))

      const removeSkill = (name: string) =>
        writeLock.withPermits(1)(
          Effect.gen(function* () {
            if (!(yield* skillExists(name))) {
              return yield* new ExtensionNotFound({ kind: "skill", name })
            }
            const dir = yield* skillDir(name)
            yield* fs.remove(dir, { recursive: true }).pipe(Effect.orDie)
            yield* Ref.update(version, (n) => n + 1)
          }),
        )

      const forAgent = (
        alsoOn: ReadonlyArray<string> = [],
        inProject: Readonly<Record<string, boolean>> = {},
      ) =>
        Effect.gen(function* () {
          const current = yield* Ref.get(version)
          const file = yield* readMcpFile
          const on = file.servers.filter(
            ([name]) =>
              alsoOn.includes(name) ||
              mcpServerIsOn(
                { name, source: "humanity", enabled: !file.disabled.has(name) },
                inProject,
              ),
          )
          const found = agentMcpServers(on, process.env)
          const upstreams = yield* Effect.forEach(
            on.filter(([name]) => Object.hasOwn(found.mcpServers, name)),
            ([name, server]) => signedInTo(name, server),
          )
          return {
            version: current,
            ...found,
            upstreams: upstreams.filter((each) => each !== undefined),
            plugins: [config.pluginDir],
          } satisfies AgentExtensionsSnapshot
        })

      const projectMcpServers = (folder: string, inProject: Readonly<Record<string, boolean>>) =>
        Effect.map(readJson(join(folder, ".mcp.json")), (document) => {
          const servers = readMcpServers(document)
          const [on, off] = [true, false].map((wanted) =>
            servers.filter(
              ([name]) =>
                mcpServerIsOn({ name, source: "project", enabled: true }, inProject) === wanted,
            ),
          )
          const found = agentMcpServers(on ?? [], process.env)
          return {
            ...found,
            off: [...(off ?? []).map(([name]) => name), ...found.skipped.map(({ name }) => name)],
          }
        })

      const ownServer = (name: string) =>
        Effect.flatMap(readMcpFile, (file) => {
          const server = findServer(file, name)
          return server === undefined
            ? Effect.fail(new ExtensionNotFound({ kind: "mcp", name }))
            : Effect.succeed(server)
        })

      const signInMcpServer = (name: string) =>
        Effect.flatMap(ownServer(name), (server) => {
          const target = signInTarget(name, server)
          return target === undefined
            ? Effect.fail(
                new ExtensionInvalid({ reason: `${name} has a key of its own, or needs none.` }),
              )
            : signIns.start(target)
        })

      const signOutMcpServer = (name: string) =>
        Effect.flatMap(ownServer(name), (server) => {
          const target = signInTarget(name, server)
          return target === undefined ? Effect.void : signIns.signOut(target)
        })

      const checkMcpServer = (name: string) =>
        Effect.gen(function* () {
          const server = yield* ownServer(name)
          const problem = mcpServerProblem(name, server, process.env)
          if (problem !== undefined) {
            return { _tag: "Failed", reason: problem } satisfies McpServerCheck
          }
          const agentServer = toAgentMcpServer(server, process.env)
          const target = signInTarget(name, server)
          const check = (token: string | undefined) =>
            checkServer(
              agentServer.type === "stdio" || token === undefined
                ? agentServer
                : {
                    ...agentServer,
                    headers: { ...agentServer.headers, Authorization: `Bearer ${token}` },
                  },
              config.home,
            ).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner))
          const token = target === undefined ? undefined : yield* signIns.accessToken(target)
          const first = yield* check(token)
          if (first._tag !== "NeedsSignIn") return first
          if (target === undefined) {
            return server._tag !== "stdio" && Object.keys(server.headers).length > 0
              ? ({ _tag: "Failed", reason: "It refused the key it was given." } as const)
              : first
          }
          const next = token === undefined ? undefined : yield* signIns.accessToken(target, token)
          const second = next === undefined ? first : yield* check(next)
          return second._tag === "NeedsSignIn"
            ? { ...second, offered: yield* signIns.offered(target) }
            : second
        }).pipe(Effect.withSpan("ExtensionsService.checkMcpServer"))

      return ExtensionsService.of({
        list,
        projectMcpServers,
        checkMcpServer,
        signInMcpServer,
        signOutMcpServer,
        saveMcpServer,
        importMcpServers,
        setMcpServerEnabled,
        removeMcpServer,
        saveSkill,
        removeSkill,
        forAgent,
        skillsForThread,
        skillNames,
      })
    }).pipe(Effect.orDie),
  ).pipe(Layer.provideMerge(McpSignIn.layer))
}
