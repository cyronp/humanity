import { type SignInWay, signInWays } from "./signIn.ts"
import type { TerminalCommand } from "../terminal/commandTerminal.ts"
import { setupArgs, setupOf, setupVariables } from "../agent/agentSetup.ts"
import {
  ADDED_PROVIDER,
  type AddedAgent,
  type AddedAgentSource,
  DEFAULT_ACCOUNT,
  ExtensionInvalid,
  type ExtraModel,
  isReasoningEffort,
  type ListedAgent,
  MAX_ADDED_AGENT_NAME,
  planConnection,
  type ProviderConnection,
  type ProviderModel,
  type ProviderStatus,
  splitWords,
} from "@humanity/contracts"
import {
  Context,
  DateTime,
  Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  Schema,
  Semaphore,
  Deferred,
} from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { createHash } from "node:crypto"
import { createWriteStream } from "node:fs"
import { homedir } from "node:os"
import { basename, isAbsolute, join, resolve } from "node:path"
import { Readable, Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { AcpConnect, AcpProfile, AcpRunContext } from "../agent/AcpRunner.ts"
import { type CliLaunch, launchFor, locateCli, systemLocateOptions } from "../agent/installedCli.ts"
import { systemPromptAppend } from "../agent/instructions.ts"
import { expandHome, isInsideDir } from "../paths.ts"
import { runProcess } from "../process.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { decode, isRecord } from "../unknown.ts"
import { AcpFailed, AUTH_REQUIRED, connectAcp } from "./Connection.ts"
import { SessionResponse } from "./protocol.ts"
import {
  builtInHere,
  commandShown,
  decodePublicList,
  type ListedRecord,
  nameOfPackage,
  platformKey,
  problemHere,
  PUBLIC_LIST_URL,
} from "./publicList.ts"

const LIST_TTL_MS = 60 * 60_000
const LIST_TIMEOUT_MS = 15_000
const LIST_LIMIT = 4 * 1024 * 1024
const INSTALL_TIMEOUT = "20 minutes"
const INSTALL_TIMEOUT_MS = 20 * 60_000
const ARCHIVE_LIMIT = 1024 * 1024 * 1024
const PROBE_TIMEOUT = "1 minute"
const SIGN_IN_TIMEOUT = "10 minutes"
const CONNECTED_TTL = Duration.minutes(30)
const OTHER_TTL = Duration.seconds(30)

const GONE = "That agent is not in Humanity any more. Pick another one."

const AgentRecord = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  listedId: Schema.NullOr(Schema.String),
  version: Schema.NullOr(Schema.String),
  /** A full path, or a command found on the computer as it starts. */
  program: Schema.String,
  args: Schema.Array(Schema.String),
  env: Schema.Record(Schema.String, Schema.String),
  /** As the human knows it. */
  command: Schema.String,
})
type AgentRecord = typeof AgentRecord.Type

const decodeAgents = decode(Schema.fromJsonString(Schema.Array(AgentRecord)))
const decodeSession = decode(SessionResponse)
const decodePackage = decode(
  Schema.fromJsonString(
    Schema.Struct({
      bin: Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.String)]),
    }),
  ),
)

const refuse = ({ method }: { readonly method: string }) =>
  Effect.fail(
    new AcpFailed({ reason: `Humanity does not answer ${method} now.`, unsupported: true }),
  )

const invalid = (reason: string) => new ExtensionInvalid({ reason })

const choicesIn = (options: unknown): ReadonlyArray<Record<string, unknown>> =>
  Array.isArray(options)
    ? options.flatMap((entry: unknown) =>
        !isRecord(entry)
          ? []
          : Array.isArray(entry["options"])
            ? choicesIn(entry["options"])
            : typeof entry["value"] === "string"
              ? [entry]
              : [],
      )
    : []

const textOf = (value: unknown, otherwise = "") =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : otherwise

/** What the agent's new session offers, each named after the agent: one list holds them all. */
export const modelsOffered = (
  agent: { readonly id: string; readonly name: string },
  response: unknown,
  extra: ReadonlyArray<ExtraModel> = [],
): ReadonlyArray<ProviderModel> => {
  const session = Option.getOrUndefined(decodeSession(response))
  const options = (session?.configOptions ?? []).filter(isRecord)
  const choices = choicesIn(
    options.find((option) => option["category"] === "model" || option["id"] === "model")?.[
      "options"
    ],
  )
  const efforts = choicesIn(
    options.find((option) => option["category"] === "thought_level")?.["options"],
  ).flatMap((choice) => (isReasoningEffort(choice["value"]) ? [choice["value"]] : []))
  const reported: unknown = isRecord(response) ? response["models"] : undefined
  const listed = isRecord(reported) ? reported["availableModels"] : undefined
  const models =
    choices.length > 0
      ? choices.map((choice) => ({
          value: textOf(choice["value"]),
          name: textOf(choice["name"], textOf(choice["value"])),
          description: textOf(choice["description"]),
        }))
      : (Array.isArray(listed) ? listed.filter(isRecord) : []).map((model) => ({
          value: textOf(model["modelId"]),
          name: textOf(model["name"], textOf(model["modelId"])),
          description: textOf(model["description"]),
        }))
  const withEfforts = efforts.length === 0 ? {} : { efforts }
  return [
    {
      value: agent.id,
      displayName: agent.name,
      description: "The model its own settings pick",
      ...withEfforts,
    },
    ...[
      ...models,
      ...extra
        .filter(({ value }) => !models.some((model) => model.value === value))
        .map(({ value, name }) => ({
          value,
          name: textOf(name, value),
          description: "Added by you",
        })),
    ]
      .filter((model) => model.value !== "")
      .map((model) => ({
        value: `${agent.id}/${model.value}`,
        displayName: `${agent.name} · ${model.name}`,
        description: model.description,
        ...withEfforts,
      })),
  ]
}

const idFor = (name: string, taken: ReadonlySet<string>): string => {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, MAX_ADDED_AGENT_NAME) || "agent"
  for (let count = 1; ; count += 1) {
    const id = count === 1 ? base : `${base}-${count}`
    if (id !== DEFAULT_ACCOUNT && !taken.has(id)) return id
  }
}

export interface AgentState {
  readonly id: string
  readonly name: string
  readonly status: ProviderStatus
}

interface StatusCheck {
  readonly record: AgentRecord
  readonly cached: Effect.Effect<ProviderStatus>
  readonly forget: Effect.Effect<void>
}

/** The agents the human added in Settings, in an owner-only file, and what runs them. */
export class AddedAgents extends Context.Service<
  AddedAgents,
  {
    readonly list: (options: {
      readonly refresh: boolean
    }) => Effect.Effect<ReadonlyArray<AddedAgent>>
    readonly states: (options: {
      readonly refresh: boolean
    }) => Effect.Effect<ReadonlyArray<AgentState>>
    /** By id, in the order they were added. */
    readonly ids: Effect.Effect<ReadonlyArray<string>>
    readonly listed: Effect.Effect<ReadonlyArray<ListedAgent>, ExtensionInvalid>
    readonly add: (source: AddedAgentSource) => Effect.Effect<AddedAgent, ExtensionInvalid>
    readonly update: (id: string) => Effect.Effect<AddedAgent, ExtensionInvalid>
    readonly remove: (id: string) => Effect.Effect<void>
    /** Done once it returns nothing; else the command that goes on with it in a terminal. */
    readonly signIn: (
      id: string,
      methodId: string,
    ) => Effect.Effect<TerminalCommand | undefined, ExtensionInvalid>
    readonly stopSignIn: (id: string) => Effect.Effect<void>
    readonly nameOf: (id: string | undefined) => string
    readonly connect: (id: string | undefined) => AcpConnect
    readonly profile: (id: string | undefined) => (run: AcpRunContext) => AcpProfile
  }
>()("humanity/AddedAgents") {
  static readonly layerWith = (options: { readonly fetch: typeof fetch }) =>
    Layer.effect(
      AddedAgents,
      Effect.gen(function* () {
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const fs = yield* FileSystem.FileSystem
        const config = yield* ServerConfig
        const path = config.addedAgentsPath
        const root = config.addedAgentsDir
        const lock = Semaphore.makeUnsafe(1)
        const processEnv = Object.fromEntries(
          Object.entries(process.env).filter(
            (entry): entry is [string, string] => entry[1] !== undefined,
          ),
        )

        let agents: ReadonlyArray<AgentRecord> = yield* fs.readFileString(path).pipe(
          Effect.map((text) => Option.getOrElse(decodeAgents(text), () => [])),
          Effect.orElseSucceed((): ReadonlyArray<AgentRecord> => []),
        )

        // What was replaced or removed may have been running, so it goes at the next start.
        const clearOld = Effect.gen(function* () {
          const folders = yield* fs.readDirectory(root)
          for (const folder of folders) {
            const agent = agents.find((each) => each.id === folder)
            if (agent === undefined) {
              yield* fs.remove(join(root, folder), { recursive: true })
              continue
            }
            for (const inside of yield* fs.readDirectory(join(root, folder))) {
              if (inside === WORK_FOLDER || inside === agent.version) continue
              yield* fs.remove(join(root, folder, inside), { recursive: true })
            }
          }
        })
        yield* clearOld.pipe(Effect.ignore)

        const save = (next: ReadonlyArray<AgentRecord>) =>
          fs.writeFileString(`${path}.new`, JSON.stringify(next, null, 2), { mode: 0o600 }).pipe(
            Effect.andThen(fs.rename(`${path}.new`, path)),
            Effect.andThen(Effect.sync(() => void (agents = next))),
            Effect.mapError(() => invalid("It could not be saved.")),
          )

        const launchOf = (agent: AgentRecord): CliLaunch | undefined => {
          const program = expandHome(agent.program, homedir())
          const located = systemLocateOptions()
          return isAbsolute(program)
            ? located.exists(program)
              ? launchFor(program, located)
              : undefined
            : locateCli(program, located)
        }

        const connectTo =
          (agent: AgentRecord): AcpConnect =>
          (run) =>
            Effect.suspend(() => {
              const launch = launchOf(agent)
              if (launch === undefined) {
                return Effect.fail(
                  new AcpFailed({ reason: `${agent.program} was not found on this computer.` }),
                )
              }
              return connectAcp({
                product: agent.name,
                executable: launch.command,
                args: [...launch.args, ...agent.args, ...setupArgs(ADDED_PROVIDER, agent.id)],
                cwd: run.cwd,
                env: {
                  ...processEnv,
                  ...agent.env,
                  ...setupVariables(ADDED_PROVIDER, agent.id),
                  ...run.environment,
                },
                onRequest: run.onRequest,
                onNotification: run.onNotification,
              })
            }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner))

        // Answering at all is what tells an agent from any other program: one that still has to be
        // set up with its own tools is added, and says so.
        const answered = new WeakMap<AgentRecord, ReadonlyArray<SignInWay>>()

        const probe = (agent: AgentRecord) =>
          Effect.gen(function* () {
            const cwd = join(root, agent.id, WORK_FOLDER)
            yield* fs.makeDirectory(cwd, { recursive: true }).pipe(Effect.ignore)
            const connection = yield* connectTo(agent)({
              cwd,
              onRequest: refuse,
              onNotification: () => Effect.void,
            })
            answered.set(agent, signInWays(connection.agent.authMethods))
            const version = connection.agent.agentInfo?.version ?? null
            const opened = yield* connection
              .request("session/new", { cwd, mcpServers: [] })
              .pipe(
                Effect.catch((error) =>
                  error.code === AUTH_REQUIRED ? Effect.succeed(undefined) : Effect.fail(error),
                ),
              )
            if (opened === undefined) {
              return { connection: { _tag: "SignedOut" } as const, models: [], version }
            }
            const sessionId = isRecord(opened) ? opened["sessionId"] : undefined
            const closes = connection.agent.agentCapabilities?.sessionCapabilities?.close
            if (typeof sessionId === "string" && closes !== undefined && closes !== null) {
              yield* connection
                .request("session/close", { sessionId })
                .pipe(Effect.timeoutOption("2 seconds"), Effect.ignore)
            }
            return {
              connection: planConnection(
                version === null ? agent.name : `${agent.name} ${version}`,
              ),
              models: modelsOffered(agent, opened, setupOf(ADDED_PROVIDER, agent.id).models),
              version,
            }
          }).pipe(
            Effect.scoped,
            Effect.timeoutOrElse({
              duration: PROBE_TIMEOUT,
              orElse: () =>
                Effect.fail(
                  new AcpFailed({
                    reason: `${agent.name} did not answer within ${PROBE_TIMEOUT}.`,
                  }),
                ),
            }),
          )

        const check = (agent: AgentRecord): Effect.Effect<ProviderStatus> =>
          Effect.gen(function* () {
            const found = yield* probe(agent).pipe(
              Effect.catch((error) =>
                Effect.logWarning(`${agent.name} check failed`, error.reason).pipe(
                  Effect.as({
                    connection: {
                      _tag: "Unavailable",
                      reason: error.reason,
                    } as ProviderConnection,
                    models: [] as ReadonlyArray<ProviderModel>,
                    version: null,
                  }),
                ),
              ),
            )
            return {
              connection: found.connection,
              models: [...found.models],
              cliVersion: found.version,
              home: null,
              executable: launchOf(agent)?.path ?? null,
              checkedAt: DateTime.formatIso(yield* DateTime.now),
            } satisfies ProviderStatus
          })

        const checks = new Map<string, StatusCheck>()
        const checkOf = (agent: AgentRecord) =>
          Effect.gen(function* () {
            const known = checks.get(agent.id)
            if (known?.record === agent) return known
            const [cached, forget] = yield* Effect.cachedInvalidateWithTTL(check(agent), (exit) =>
              exit._tag === "Success" && exit.value.connection._tag === "Connected"
                ? CONNECTED_TTL
                : OTHER_TTL,
            )
            const made: StatusCheck = { record: agent, cached, forget }
            checks.set(agent.id, made)
            return made
          })
        const statusOf = (agent: AgentRecord, refresh: boolean) =>
          Effect.gen(function* () {
            const known = yield* checkOf(agent)
            if (refresh) yield* known.forget
            return yield* known.cached
          })

        let fetched:
          { readonly at: number; readonly agents: ReadonlyArray<ListedRecord> } | undefined
        const readList = Effect.suspend(() =>
          fetched !== undefined && Date.now() - fetched.at < LIST_TTL_MS
            ? Effect.succeed(fetched.agents)
            : Effect.tryPromise({
                try: async () => {
                  const response = await options.fetch(PUBLIC_LIST_URL, {
                    signal: AbortSignal.timeout(LIST_TIMEOUT_MS),
                  })
                  if (!response.ok) throw new Error(`it answered ${response.status}`)
                  const text = await response.text()
                  if (text.length > LIST_LIMIT) throw new Error("it is too large")
                  return decodePublicList(text)
                },
                catch: (error) =>
                  invalid(
                    `The list of agents could not be read: ${error instanceof Error ? error.message : String(error)}.`,
                  ),
              }).pipe(
                Effect.tap((found) =>
                  Effect.sync(() => void (fetched = { at: Date.now(), agents: found })),
                ),
              ),
        )

        const shown = (
          agent: AgentRecord,
          connection: ProviderConnection,
          publicList: ReadonlyArray<ListedRecord>,
        ): AddedAgent => {
          const latest = publicList.find((each) => each.id === agent.listedId)?.version
          return {
            id: agent.id,
            name: agent.name,
            command: agent.command,
            version: agent.version,
            newer: latest === undefined || latest === agent.version ? null : latest,
            connection,
            signIns:
              connection._tag !== "Connected"
                ? (answered.get(agent) ?? []).map(({ id, name, description }) => ({
                    id,
                    name,
                    description,
                  }))
                : [],
          }
        }

        const states = ({ refresh }: { readonly refresh: boolean }) =>
          Effect.suspend(() =>
            Effect.forEach(
              agents,
              (agent) =>
                Effect.map(statusOf(agent, refresh), (status): AgentState => ({
                  id: agent.id,
                  name: agent.name,
                  status,
                })),
              { concurrency: 4 },
            ),
          )

        const list = ({ refresh }: { readonly refresh: boolean }) =>
          Effect.gen(function* () {
            const now = agents
            const [found, publicList] = yield* Effect.all(
              [
                states({ refresh }),
                now.some((agent) => agent.listedId !== null)
                  ? readList.pipe(Effect.orElseSucceed((): ReadonlyArray<ListedRecord> => []))
                  : Effect.succeed<ReadonlyArray<ListedRecord>>([]),
              ],
              { concurrency: 2 },
            )
            return now.flatMap((agent) => {
              const state = found.find((each) => each.id === agent.id)
              return state === undefined ? [] : [shown(agent, state.status.connection, publicList)]
            })
          })

        const run = (launch: CliLaunch, args: ReadonlyArray<string>, cwd: string) =>
          runProcess(
            spawner,
            ChildProcess.make(launch.command, [...launch.args, ...args], {
              cwd,
              extendEnv: true,
              stdin: "ignore",
            }),
          ).pipe(
            Effect.mapError((error) =>
              invalid(`${basename(launch.path)} did not start: ${String(error)}`),
            ),
            Effect.flatMap((ran) =>
              ran.exitCode === 0
                ? Effect.succeed(ran)
                : Effect.fail(
                    invalid(
                      (ran.stderr.trim() || ran.stdout.trim()).slice(-600) ||
                        `${basename(launch.path)} ended with code ${ran.exitCode}.`,
                    ),
                  ),
            ),
            Effect.timeoutOrElse({
              duration: INSTALL_TIMEOUT,
              orElse: () => Effect.fail(invalid(`It did not finish within ${INSTALL_TIMEOUT}.`)),
            }),
          )

        const needs = (command: string, get: string) =>
          Effect.suspend(() => {
            const found =
              command === "npm"
                ? locateNpm()
                : isAbsolute(command)
                  ? launchFor(command, systemLocateOptions())
                  : locateCli(command)
            return found === undefined
              ? Effect.fail(invalid(`It needs ${command}, which was not found. ${get}`))
              : Effect.succeed(found)
          })

        const fromNpm = (folder: string, spec: string) =>
          Effect.gen(function* () {
            const npm = yield* needs("npm", "Install Node.js, then try again.")
            yield* run(
              npm,
              [
                "install",
                "--prefix",
                folder,
                "--cache",
                join(folder, ".npm-cache"),
                "--no-audit",
                "--no-fund",
                "--loglevel=error",
                spec,
              ],
              folder,
            )
            yield* fs.remove(join(folder, ".npm-cache"), { recursive: true }).pipe(Effect.ignore)
            const name = nameOfPackage(spec)
            const manifest = yield* fs
              .readFileString(join(folder, "node_modules", ...name.split("/"), "package.json"))
              .pipe(
                Effect.map(decodePackage),
                Effect.orElseSucceed(() => Option.none()),
              )
            const plain = name.split("/").at(-1) ?? name
            const bin = Option.isNone(manifest)
              ? undefined
              : typeof manifest.value.bin === "string"
                ? plain
                : plain in manifest.value.bin
                  ? plain
                  : Object.keys(manifest.value.bin)[0]
            if (bin === undefined || bin !== basename(bin)) {
              return yield* invalid(`${spec} has no command to start.`)
            }
            return join("node_modules", ".bin", process.platform === "win32" ? `${bin}.cmd` : bin)
          })

        const download = (url: string, to: string, sha256: string | undefined) =>
          Effect.tryPromise({
            try: async () => {
              const response = await options.fetch(url, {
                signal: AbortSignal.timeout(INSTALL_TIMEOUT_MS),
              })
              if (!response.ok || response.body === null) {
                throw new Error(`The download answered ${response.status}.`)
              }
              const hash = createHash("sha256")
              let size = 0
              await pipeline(
                Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
                new Transform({
                  transform(chunk: Buffer, _encoding, next) {
                    size += chunk.length
                    hash.update(chunk)
                    next(
                      size > ARCHIVE_LIMIT ? new Error("The download is too large.") : null,
                      chunk,
                    )
                  },
                }),
                createWriteStream(to),
              )
              const got = hash.digest("hex")
              if (sha256 !== undefined && got !== sha256.toLowerCase()) {
                throw new Error("The download is not the file the list names, so it was not kept.")
              }
            },
            catch: (error) => invalid(error instanceof Error ? error.message : String(error)),
          })

        const fromArchive = (
          folder: string,
          target: NonNullable<ListedRecord["distribution"]["binary"]>[string],
        ) =>
          Effect.gen(function* () {
            const program = resolve(folder, target.cmd)
            if (!isInsideDir(folder, program)) {
              return yield* invalid("The list names a program outside of what it downloads.")
            }
            const file = basename(new URL(target.archive).pathname)
            const kind = /\.(tar\.gz|tgz|tar\.bz2|tbz2|tar\.xz|zip)$/i
              .exec(file)?.[1]
              ?.toLowerCase()
            if (kind === undefined) {
              yield* download(target.archive, program, target.sha256)
            } else {
              const archive = join(folder, `.download.${kind}`)
              yield* download(target.archive, archive, target.sha256)
              if (kind === "zip" && process.platform === "linux") {
                yield* run(
                  yield* needs("unzip", "Install it, then try again."),
                  ["-q", archive, "-d", folder],
                  folder,
                )
              } else {
                yield* run(yield* needs(systemTar(), ""), ["-xf", archive, "-C", folder], folder)
              }
              yield* fs.remove(archive).pipe(Effect.ignore)
            }
            yield* fs
              .chmod(program, 0o755)
              .pipe(
                Effect.mapError(() =>
                  invalid("The download does not hold the program the list names."),
                ),
              )
            return program.slice(folder.length + 1)
          })

        const install = (id: string, agent: ListedRecord) =>
          Effect.gen(function* () {
            const problem = problemHere(agent)
            if (problem !== null) return yield* invalid(problem)
            const target = agent.distribution.binary?.[platformKey()]
            const { npx, uvx } = agent.distribution
            const base = {
              id,
              name: agent.name,
              listedId: agent.id,
              version: agent.version,
            }
            if (npx === undefined && target === undefined && uvx !== undefined) {
              const launch = yield* needs("uvx", "Install uv, then try again.")
              return {
                ...base,
                program: launch.path,
                args: [uvx.package, ...(uvx.args ?? [])],
                env: {
                  ...uvx.env,
                  UV_CACHE_DIR: join(root, id, agent.version, "uv"),
                },
                command: commandShown("uvx", [uvx.package, ...(uvx.args ?? [])]),
              } satisfies AgentRecord
            }
            const from = npx ?? target
            if (from === undefined) return yield* invalid(`${agent.name} can't be installed here.`)
            const folder = join(root, id, agent.version)
            const fresh = `${folder}.new`
            yield* fs.remove(fresh, { recursive: true, force: true }).pipe(Effect.ignore)
            yield* fs
              .makeDirectory(fresh, { recursive: true })
              .pipe(Effect.mapError(() => invalid("Its folder could not be made.")))
            const program = yield* (
              npx === undefined ? fromArchive(fresh, target!) : fromNpm(fresh, npx.package)
            ).pipe(
              Effect.tapError(() =>
                fs.remove(fresh, { recursive: true, force: true }).pipe(Effect.ignore),
              ),
            )
            yield* fs.remove(folder, { recursive: true, force: true }).pipe(
              Effect.andThen(fs.rename(fresh, folder)),
              Effect.mapError(() => invalid("It could not be put in its folder.")),
            )
            return {
              ...base,
              program: join(folder, program),
              args: [...(from.args ?? [])],
              env: { ...from.env },
              command: commandShown(
                npx === undefined ? basename(program) : npx.package,
                from.args ?? [],
              ),
            } satisfies AgentRecord
          })

        const typed = (name: string, text: string) =>
          Effect.gen(function* () {
            const wanted = name.trim()
            if (wanted === "" || wanted.length > MAX_ADDED_AGENT_NAME) {
              return yield* invalid(`Give it a name of up to ${MAX_ADDED_AGENT_NAME} characters.`)
            }
            const [program, ...args] = splitWords(text)
            if (program === undefined) return yield* invalid("Type the command that starts it.")
            return {
              id: idFor(wanted, new Set(agents.map((agent) => agent.id))),
              name: wanted,
              listedId: null,
              version: null,
              program,
              args,
              env: {},
              command: text.trim(),
            } satisfies AgentRecord
          })

        const wantedFrom = (id: string) =>
          Effect.flatMap(readList, (found) => {
            const agent = found.find((each) => each.id === id)
            return agent === undefined
              ? Effect.fail(invalid("That agent is not in the list any more."))
              : Effect.succeed(agent)
          })

        const tried = (agent: AgentRecord) =>
          Effect.gen(function* () {
            const status = yield* statusOf(agent, true)
            if (status.connection._tag === "Unavailable" && !answered.has(agent)) {
              checks.delete(agent.id)
              return yield* invalid(status.connection.reason)
            }
            return status.connection
          })

        const add = (source: AddedAgentSource) =>
          lock.withPermits(1)(
            Effect.gen(function* () {
              const taken = (name: string) =>
                agents.some((agent) => agent.name.toLowerCase() === name.trim().toLowerCase())
              if (source._tag === "Command" && taken(source.name)) {
                return yield* invalid(`There already is a "${source.name.trim()}".`)
              }
              const agent =
                source._tag === "Command"
                  ? yield* typed(source.name, source.command)
                  : yield* Effect.gen(function* () {
                      const found = yield* wantedFrom(source.id)
                      if (agents.some((each) => each.listedId === found.id) || taken(found.name)) {
                        return yield* invalid(`There already is a "${found.name}".`)
                      }
                      return yield* install(
                        idFor(found.id, new Set(agents.map((each) => each.id))),
                        found,
                      )
                    })
              const connection = yield* tried(agent)
              yield* save([...agents, agent])
              return shown(agent, connection, fetched?.agents ?? [])
            }),
          )

        const update = (id: string) =>
          lock.withPermits(1)(
            Effect.gen(function* () {
              const current = agents.find((agent) => agent.id === id)
              if (current?.listedId == null) return yield* invalid(GONE)
              const latest = yield* wantedFrom(current.listedId)
              if (latest.version === current.version) {
                return shown(current, (yield* statusOf(current, false)).connection, [latest])
              }
              const agent = yield* install(id, latest)
              const connection = yield* tried(agent)
              yield* save(agents.map((each) => (each.id === id ? agent : each)))
              return shown(agent, connection, [latest])
            }),
          )

        const signingIn = new Map<string, Deferred.Deferred<void>>()
        const stopSignIn = (id: string) =>
          Effect.suspend(() => {
            const running = signingIn.get(id)
            return running === undefined ? Effect.void : Deferred.succeed(running, undefined)
          }).pipe(Effect.asVoid)

        // The agent opens the browser itself, and answers once the human is through.
        const signInByItself = (agent: AgentRecord, methodId: string) =>
          Effect.gen(function* () {
            yield* stopSignIn(agent.id)
            const stopped = yield* Deferred.make<void>()
            signingIn.set(agent.id, stopped)
            const cwd = join(root, agent.id, WORK_FOLDER)
            yield* fs.makeDirectory(cwd, { recursive: true }).pipe(Effect.ignore)
            const signedIn = Effect.flatMap(
              connectTo(agent)({ cwd, onRequest: refuse, onNotification: () => Effect.void }),
              (connection) => connection.request("authenticate", { methodId }),
            ).pipe(
              Effect.scoped,
              Effect.mapError((error) => invalid(error.reason)),
              Effect.timeoutOrElse({
                duration: SIGN_IN_TIMEOUT,
                orElse: () => Effect.fail(invalid("The sign-in was not finished in time.")),
              }),
            )
            yield* Effect.raceFirst(
              signedIn,
              Effect.andThen(
                Deferred.await(stopped),
                Effect.fail(invalid("The sign-in was stopped.")),
              ),
            ).pipe(
              Effect.ensuring(
                Effect.sync(() => {
                  if (signingIn.get(agent.id) === stopped) signingIn.delete(agent.id)
                }),
              ),
            )
            yield* Effect.flatMap(checkOf(agent), (known) => known.forget)
          })

        const signIn = (id: string, methodId: string) =>
          Effect.gen(function* () {
            const agent = agents.find((each) => each.id === id)
            if (agent === undefined) return yield* invalid(GONE)
            const way = answered.get(agent)?.find((each) => each.id === methodId)
            if (way === undefined) return yield* invalid("Check the agent again, then sign in.")
            if (way.terminal === undefined) {
              yield* signInByItself(agent, methodId)
              return undefined
            }
            const launch = launchOf(agent)
            if (launch === undefined) {
              return yield* invalid(`${agent.program} was not found on this computer.`)
            }
            return {
              title: agent.name,
              executable: launch.command,
              args: [
                ...launch.args,
                ...agent.args,
                ...setupArgs(ADDED_PROVIDER, agent.id),
                ...way.terminal.args,
              ],
              env: {
                ...agent.env,
                ...setupVariables(ADDED_PROVIDER, agent.id),
                ...way.terminal.env,
              },
            } satisfies TerminalCommand
          })

        const find = (id: string | undefined) => agents.find((agent) => agent.id === id)

        return AddedAgents.of({
          list,
          states,
          ids: Effect.sync(() => agents.map((agent) => agent.id)),
          listed: Effect.map(readList, (found) =>
            found
              .filter((agent) => !builtInHere(agent.id))
              .map((agent): ListedAgent => ({
                id: agent.id,
                name: agent.name,
                version: agent.version,
                description: agent.description,
                website: agent.website ?? agent.repository ?? null,
                problem: agents.some((each) => each.listedId === agent.id)
                  ? "Added"
                  : problemHere(agent),
              })),
          ),
          add,
          update,
          remove: (id) =>
            lock.withPermits(1)(
              Effect.suspend(() => save(agents.filter((agent) => agent.id !== id))).pipe(
                Effect.tap(() => Effect.sync(() => void checks.delete(id))),
                Effect.orDie,
              ),
            ),
          signIn,
          stopSignIn,
          nameOf: (id) => find(id)?.name ?? "The agent",
          connect: (id) => (run) => {
            const agent = find(id)
            return agent === undefined
              ? Effect.fail(new AcpFailed({ reason: GONE }))
              : connectTo(agent)(run)
          },
          profile: (id) => (run) => ({
            product: find(id)?.name ?? "The agent",
            instructionsInPrompt: systemPromptAppend(run.offersOpenThread, run.workspace),
          }),
        })
      }),
    )

  static readonly layerTest = (options: {
    readonly id: string
    readonly name: string
    readonly connect: AcpConnect
  }) =>
    Layer.succeed(AddedAgents, {
      list: () => Effect.succeed([]),
      states: () => Effect.succeed([]),
      ids: Effect.succeed([options.id]),
      listed: Effect.succeed([]),
      add: () => Effect.fail(invalid("Not used by this test.")),
      update: () => Effect.fail(invalid("Not used by this test.")),
      remove: () => Effect.void,
      signIn: () => Effect.fail(invalid("Not used by this test.")),
      stopSignIn: () => Effect.void,
      nameOf: () => options.name,
      connect: () => options.connect,
      profile: () => () => ({ product: options.name }),
    })

  static readonly layer = Layer.suspend(() => AddedAgents.layerWith({ fetch }))
}

const WORK_FOLDER = "work"

/** Windows' own tar, since the one of Git for Windows reads no zip. */
const systemTar = () =>
  process.platform === "win32"
    ? join(process.env["SystemRoot"] ?? "C:\\Windows", "System32", "tar.exe")
    : "tar"

// npm's shim on Windows names its script in a way `launchFor` does not read.
const locateNpm = (): CliLaunch | undefined => {
  const found = locateCli("npm")
  if (found !== undefined || process.platform !== "win32") return found
  const node = locateCli("node")
  if (node === undefined) return undefined
  const script = join(node.path, "..", "node_modules", "npm", "bin", "npm-cli.js")
  return systemLocateOptions().exists(script)
    ? { path: script, command: node.command, args: [script], script }
    : undefined
}
