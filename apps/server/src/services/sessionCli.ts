import { setupVariables } from "../agent/agentSetup.ts"
import {
  type AgentProvider,
  CLI_COMMANDS,
  CLI_CONFIG_VARIABLES,
  CLI_LIVE_PROVIDERS,
  CLI_RESUME_ARGS,
  type ChatMessage,
  CliOpenUnavailable,
  isBuiltIn,
  type MessageContent,
  PROVIDER_NAMES,
  type Session,
  SessionEnded,
  SessionId,
  type SessionNotFound,
  type ToolCall,
} from "@humanity/contracts"
import { Effect, Fiber, Option, Schema, type Scope, Semaphore } from "effect"
import { randomUUID } from "node:crypto"
import { delimiter, dirname } from "node:path"
import { cliCommandLine } from "../agent/cliTranscript.ts"
import { locateCli } from "../agent/installedCli.ts"
import type { SessionRepo } from "../db/SessionRepo.ts"
import { CliCursor, type CliSource, type CliTranscripts } from "./CliTranscripts.ts"
import { shellKindOf } from "../terminal/shells.ts"
import type { TerminalService } from "../terminal/TerminalService.ts"
import type { SessionEvents } from "./SessionEvents.ts"
import { shellReady } from "./sessionScripts.ts"

const WATCH_EVERY = "2 seconds"
const CLI_SHELL_READY_MS = 5_000
const EXIT_WAIT_MS = 30 * 60_000

const encodeCursor = Schema.encodeSync(Schema.fromJsonString(CliCursor))
const decodeCursor = Schema.decodeUnknownOption(Schema.fromJsonString(CliCursor))

const samePath = (a: string, b: string) =>
  process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b

const onPath = (file: string) =>
  (process.env["PATH"] ?? process.env["Path"] ?? "")
    .split(delimiter)
    .some((folder) => folder !== "" && samePath(folder, dirname(file)))

export const cliExecutable = (command: string, path: string) => (onPath(path) ? command : path)

export const makeCliHandover = (deps: {
  readonly repo: SessionRepo["Service"]
  readonly events: SessionEvents["Service"]
  readonly cli: CliTranscripts["Service"]
  readonly terminals: TerminalService["Service"]
  readonly scope: Scope.Scope
  readonly now: Effect.Effect<string>
  readonly get: (sessionId: string) => Effect.Effect<Session, SessionNotFound>
  readonly stopRun: (sessionId: string) => Effect.Effect<void>
  readonly accountDir: (session: Session) => Effect.Effect<string | undefined>
  readonly publishSession: (sessionId: string) => Effect.Effect<Session, SessionNotFound>
}) =>
  Effect.gen(function* () {
    const { repo, events, cli, terminals, now, get } = deps
    const lock = yield* Semaphore.make(1)
    const watchers = new Map<string, Fiber.Fiber<void>>()
    const exits = new Map<string, Fiber.Fiber<void>>()
    const cliTerminals = new Map<string, string>()

    const refused = (reason: string) => new CliOpenUnavailable({ reason })

    const sourceOf = (session: Session) =>
      Effect.gen(function* () {
        if (session.sdkSessionId === null) return undefined
        return {
          provider: session.provider,
          sessionId: session.sdkSessionId,
          folder: session.worktreePath,
          configDir: yield* deps.accountDir(session),
        } satisfies CliSource
      })

    const notice = (sessionId: string, text: string, level: "info" | "warning" = "info") =>
      insert(sessionId, { _tag: "notice", level, text }, undefined, undefined)

    const insert = (
      sessionId: string,
      content: MessageContent,
      raw: unknown,
      createdAt: string | undefined,
    ) =>
      Effect.gen(function* () {
        const message: ChatMessage = {
          id: randomUUID(),
          sessionId: SessionId.make(sessionId),
          content,
          createdAt: createdAt ?? (yield* now),
        }
        yield* repo.insertMessage(message, raw)
        yield* events.publish(sessionId, { _tag: "AgentMessage", message })
      })

    const applyEntry = (session: Session, content: MessageContent, raw: unknown, at: string) =>
      Effect.gen(function* () {
        yield* insert(
          session.id,
          content._tag === "user" ? { ...content, fromCli: true } : content,
          raw,
          at,
        )
        if (content._tag === "assistant") {
          for (const block of content.blocks) {
            if (block._tag !== "tool_use") continue
            const toolCall: ToolCall = {
              id: randomUUID(),
              sessionId: session.id,
              toolUseId: block.toolUseId,
              toolName: block.toolName,
              input: block.input,
              output: null,
              ...(content.parentToolUseId === null
                ? {}
                : { parentToolUseId: content.parentToolUseId }),
              status: "running",
              startedAt: at,
              finishedAt: null,
            }
            yield* repo.insertToolCall(toolCall)
            yield* events.publish(session.id, { _tag: "ToolCallStarted", toolCall })
          }
        }
        if (content._tag === "tool_results") {
          for (const result of content.results) {
            const updated = yield* repo.finishToolCall(session.id, result.toolUseId, {
              status: result.isError ? "failed" : "succeeded",
              output: result,
              structuredOutput: undefined,
              finishedAt: at,
            })
            if (Option.isSome(updated)) {
              yield* events.publish(session.id, {
                _tag: "ToolCallFinished",
                toolCall: updated.value,
              })
            }
          }
        }
      })

    const syncLocked = (sessionId: string) =>
      Effect.gen(function* () {
        const session = yield* get(sessionId)
        if (session.cliSince == null) return 0
        const source = yield* sourceOf(session)
        const cursor = Option.getOrUndefined(decodeCursor(yield* repo.getCliCursor(sessionId)))
        if (source === undefined || cursor === undefined) return 0
        const read = yield* cli.read(source, cursor)
        let last = session.cliSince
        for (const entry of read.entries) {
          const at = entry.at !== undefined && entry.at > last ? entry.at : last
          last = at
          yield* applyEntry(session, entry.content, entry.raw, at)
        }
        yield* repo.setCliCursor(sessionId, encodeCursor(read.cursor))
        if (read.entries.length > 0) {
          yield* repo.update(sessionId, { updatedAt: yield* now })
          yield* deps.publishSession(sessionId)
        }
        return read.entries.length
      })

    const sync = (sessionId: string) => lock.withPermits(1)(syncLocked(sessionId))

    const stopWatching = (sessionId: string) =>
      Effect.gen(function* () {
        const fiber = watchers.get(sessionId)
        if (fiber === undefined) return
        watchers.delete(sessionId)
        yield* Fiber.interrupt(fiber)
      })

    const watch = (sessionId: string, provider: AgentProvider, file: string | undefined) =>
      Effect.gen(function* () {
        if (file === undefined || !isBuiltIn(provider) || !CLI_LIVE_PROVIDERS.includes(provider)) {
          return
        }
        yield* stopWatching(sessionId)
        let seen = yield* cli.changedAt(file)
        const loop = Effect.gen(function* () {
          for (;;) {
            yield* Effect.sleep(WATCH_EVERY)
            const changed = yield* cli.changedAt(file)
            if (changed === undefined || changed === seen) continue
            seen = changed
            yield* sync(sessionId).pipe(
              Effect.catch((error) =>
                Effect.logWarning("Humanity could not read the CLI's session.").pipe(
                  Effect.annotateLogs({ sessionId, error: String(error) }),
                ),
              ),
            )
          }
        })
        watchers.set(sessionId, yield* Effect.forkIn(loop, deps.scope))
      })

    const launchFor = (session: Session) =>
      Effect.gen(function* () {
        const { provider } = session
        const name = PROVIDER_NAMES[provider]
        const resume = isBuiltIn(provider) ? CLI_RESUME_ARGS[provider] : undefined
        if (!isBuiltIn(provider) || resume === undefined) {
          return yield* refused(`${name} threads can't be continued in its CLI yet.`)
        }
        if (session.sdkSessionId === null) {
          return yield* refused(`This thread has no ${name} session yet. Send it a message first.`)
        }
        const command = CLI_COMMANDS[provider]
        const launch = locateCli(command)
        if (launch === undefined) {
          return yield* refused(`${name}'s CLI (${command}) was not found.`)
        }
        const configDir = yield* deps.accountDir(session)
        const variable = CLI_CONFIG_VARIABLES[provider]
        const env: Record<string, string> = {
          ...setupVariables(provider),
          ...(configDir === undefined || variable === undefined
            ? {}
            : {
                [variable]: configDir,
                ...(session.provider === "antigravity"
                  ? {
                      AGY_ACP_FORCE_FILE_STORAGE: "1",
                      AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1",
                    }
                  : {}),
              }),
        }
        return {
          executable: cliExecutable(command, launch.path),
          args: resume(session.sdkSessionId),
          env,
        }
      })

    const terminalFailed = (error: { readonly message: string }) =>
      refused(`The terminal did not start: ${error.message}`)

    const openCliTerminal = (
      session: Session,
      launch: Effect.Success<ReturnType<typeof launchFor>>,
    ) =>
      Effect.gen(function* () {
        const name = PROVIDER_NAMES[session.provider]
        const terminal = yield* terminals
          .open(
            { _tag: "Session", sessionId: session.id },
            { opener: "human", title: `${name} CLI`, env: launch.env },
          )
          .pipe(Effect.mapError(terminalFailed))
        const shell = (yield* terminals.shells).find((each) => each.id === terminal.shell)
        const kind = shell === undefined ? undefined : shellKindOf(shell.path)
        const line =
          kind === undefined ? undefined : cliCommandLine(kind, launch.executable, launch.args)
        if (kind === undefined || line === undefined) {
          yield* terminals.close(terminal.id).pipe(Effect.ignore)
          return yield* refused(
            `${terminal.shellName} can't run ${name} here. Pick another shell in Settings, under Terminal.`,
          )
        }
        return { terminal, line, integrated: kind !== "cmd" }
      })

    const liveTerminal = (sessionId: string) =>
      Effect.gen(function* () {
        const id = cliTerminals.get(sessionId)
        if (id === undefined) return undefined
        const info = Option.getOrUndefined(yield* Effect.option(terminals.info(id)))
        if (info !== undefined && info.state !== "exited") return info
        cliTerminals.delete(sessionId)
        return undefined
      })

    const stopExitWatch = (sessionId: string) =>
      Effect.gen(function* () {
        const fiber = exits.get(sessionId)
        if (fiber === undefined) return
        exits.delete(sessionId)
        yield* Fiber.interrupt(fiber)
      })

    const watchExit = (sessionId: string, terminalId: string, since: string) =>
      Effect.gen(function* () {
        for (;;) {
          const waited = yield* terminals.agentWait(terminalId, {
            for: { _tag: "command" },
            since,
            timeoutMs: EXIT_WAIT_MS,
            maxLines: 1,
          })
          if (waited.outcome === "timeout") continue
          if (waited.outcome !== "command" && waited.outcome !== "exited") return
          if (cliTerminals.get(sessionId) !== terminalId) return
          exits.delete(sessionId)
          yield* takeBack(sessionId)
          return
        }
      }).pipe(Effect.ignore)

    const runInTerminal = (
      sessionId: string,
      opened: Effect.Success<ReturnType<typeof openCliTerminal>>,
    ) =>
      Effect.gen(function* () {
        const id = opened.terminal.id
        const tracked = opened.integrated
          ? yield* shellReady(terminals, id, CLI_SHELL_READY_MS)
          : false
        const since = yield* terminals.agentCursor(id)
        yield* terminals.agentWrite(id, `${opened.line}\r`)
        cliTerminals.set(sessionId, id)
        yield* stopExitWatch(sessionId)
        if (tracked) {
          exits.set(sessionId, yield* Effect.forkIn(watchExit(sessionId, id, since), deps.scope))
        }
        return yield* terminals.info(id)
      }).pipe(Effect.mapError(terminalFailed))

    const handToCli = Effect.fn("SessionService.handToCli")(function* (sessionId: string) {
      const session = yield* get(sessionId)
      if (session.status === "ended") return yield* new SessionEnded({ sessionId })
      if (session.status === "running" || session.status === "waiting_for_human") {
        return yield* refused(
          "The agent is working. Wait until it is idle, or stop it, before you continue in the CLI.",
        )
      }
      const launch = yield* launchFor(session)
      if (session.cliSince != null) {
        const running = yield* liveTerminal(sessionId)
        if (running !== undefined) return running
        return yield* runInTerminal(sessionId, yield* openCliTerminal(session, launch))
      }
      const opened = yield* openCliTerminal(session, launch)
      yield* Effect.gen(function* () {
        yield* deps.stopRun(sessionId)
        const source = yield* sourceOf(session)
        if (source === undefined) return yield* refused("This thread has no session yet.")
        const cursor = yield* cli.baseline(source)
        const since = yield* now
        yield* repo.update(sessionId, {
          cli: { since, cursor: encodeCursor(cursor) },
          updatedAt: since,
        })
        yield* insert(
          sessionId,
          { _tag: "cli_handoff", provider: session.provider, back: false },
          undefined,
          undefined,
        )
        yield* watch(sessionId, session.provider, cursor.file)
        yield* deps.publishSession(sessionId)
      }).pipe(Effect.tapError(() => terminals.close(opened.terminal.id).pipe(Effect.ignore)))
      return yield* runInTerminal(sessionId, opened)
    })

    const closeCliTerminal = (sessionId: string) =>
      Effect.gen(function* () {
        yield* stopExitWatch(sessionId)
        const id = cliTerminals.get(sessionId)
        if (id === undefined) return
        cliTerminals.delete(sessionId)
        const info = Option.getOrUndefined(yield* Effect.option(terminals.info(id)))
        if (info !== undefined && info.state !== "exited" && info.busy !== false) {
          yield* terminals.close(id).pipe(Effect.ignore)
        }
      })

    const takeBack = (sessionId: string): Effect.Effect<Session, SessionNotFound> =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          const session = yield* get(sessionId)
          if (session.cliSince == null) return session
          yield* closeCliTerminal(sessionId)
          yield* stopWatching(sessionId)
          const synced = yield* syncLocked(sessionId).pipe(
            Effect.map(() => undefined),
            Effect.catchTag("CliOpenUnavailable", (error) => Effect.succeed(error.reason)),
          )
          if (synced !== undefined) yield* notice(sessionId, synced, "warning")
          const since = session.cliSince
          const turns = (yield* repo.listMessages(sessionId)).filter(
            (message) =>
              message.createdAt >= since &&
              message.content._tag === "user" &&
              message.content.fromCli === true,
          ).length
          yield* repo.update(sessionId, {
            cli: { since: null, cursor: null },
            updatedAt: yield* now,
          })
          yield* insert(
            sessionId,
            { _tag: "cli_handoff", provider: session.provider, back: true, turns },
            undefined,
            undefined,
          )
          return yield* deps.publishSession(sessionId)
        }),
      )

    const takeBackFromCli = Effect.fn("SessionService.takeBackFromCli")(takeBack)

    const syncFromCli = Effect.fn("SessionService.syncFromCli")(function* (sessionId: string) {
      return yield* sync(sessionId)
    })

    const resumeWatchers = (sessions: ReadonlyArray<Session>) =>
      Effect.forEach(
        sessions.filter((session) => session.cliSince != null && session.status !== "ended"),
        (session) =>
          Effect.gen(function* () {
            const cursor = Option.getOrUndefined(decodeCursor(yield* repo.getCliCursor(session.id)))
            yield* watch(session.id, session.provider, cursor?.file)
          }),
        { discard: true },
      )

    const forget = (sessionId: string) =>
      Effect.gen(function* () {
        yield* stopWatching(sessionId)
        yield* stopExitWatch(sessionId)
        cliTerminals.delete(sessionId)
      })

    return { handToCli, takeBack, takeBackFromCli, syncFromCli, forget, resumeWatchers }
  })
