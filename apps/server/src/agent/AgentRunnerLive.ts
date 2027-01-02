import { claudeCommands } from "./agentCommands.ts"
import { claudeBackupModel, claudeLaunchOptions, setupVariables } from "./agentSetup.ts"
import { watchForBackup } from "./modelSwitch.ts"
import {
  type CanUseTool,
  type ElicitationResult,
  type HookCallback,
  type McpServerConfig,
  type OnElicitation,
  type PermissionResult,
  query,
  type SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk"
import {
  addedAgentIn,
  addedAgentModel,
  type ContextUsage,
  HUMANITY_MCP_SERVER,
  ONLY_IN_AUTO,
  type ReasoningEffort,
  toolMode,
} from "@humanity/contracts"
import { Deferred, Effect, Layer, Option, Queue, Stream } from "effect"
import { ChildProcessSpawner } from "effect/process"
import {
  ClaudeCode,
  claudeExecutable,
  launchAsksBeforeSkillShell,
  notInstalled,
} from "../claude/ClaudeCode.ts"
import { Codex } from "../codex/Codex.ts"
import { codexFoldersIn, readCodexProjectSettingsProblem } from "../codex/projectSettings.ts"
import { readPlanUsage } from "../claude/planUsage.ts"
import {
  type AgentExtensions,
  type AgentRun,
  type AgentRunOptions,
  AgentRunError,
  AgentRunner,
  type AgentUserMessage,
  type PermissionDecision,
  type ToolPermissionRequest,
} from "./AgentRunner.ts"
import { startCodexRun } from "./CodexRunner.ts"
import { startAcpRun } from "./AcpRunner.ts"
import { answerMcpRequest } from "./mcpRequest.ts"
import { withMentions } from "./mentions.ts"
import { systemPromptAppend } from "./instructions.ts"
import { AddedAgents } from "../acp/AddedAgents.ts"
import { isInsideDir } from "../paths.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { Kiro } from "../kiro/Kiro.ts"
import { kiroFoldersIn, readKiroProjectSettingsProblem } from "../kiro/projectSettings.ts"
import { Antigravity } from "../antigravity/Antigravity.ts"
import {
  antigravityFoldersIn,
  readAntigravityProjectSettingsProblem,
} from "../antigravity/projectSettings.ts"
import { claudeFoldersIn, readClaudeProjectSettingsProblem } from "../claude/projectSettings.ts"
import { HUMANITY_TOOL_TIMEOUT_MS } from "../mcp/HumanityMcp.ts"
import { APP_VERSION } from "../version.ts"

class Inbox<T> implements AsyncIterable<T> {
  private readonly items: Array<T> = []
  private waiting: ((result: IteratorResult<T>) => void) | undefined
  private ended = false

  push(item: T): void {
    if (this.ended) return
    if (this.waiting) {
      const resolve = this.waiting
      this.waiting = undefined
      resolve({ value: item, done: false })
    } else {
      this.items.push(item)
    }
  }

  end(): void {
    this.ended = true
    this.waiting?.({ value: undefined, done: true })
    this.waiting = undefined
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const item = this.items.shift()
        if (item !== undefined) return Promise.resolve({ value: item, done: false })
        if (this.ended) return Promise.resolve({ value: undefined, done: true })
        return new Promise((resolve) => {
          this.waiting = resolve
        })
      },
    }
  }
}

export { systemPromptAppend }

const MCP_WAIT = "20 seconds"
const EXTENSIONS_TIMEOUT = "30 seconds"
const STOP_GRACE = "15 seconds"

// Claude Code never saw the message, so it does not say that its turn ended.
const STOPPED_BEFORE_START = {
  type: "result",
  subtype: "error_during_execution",
  is_error: true,
}

const DISALLOWED_CLAUDE_TOOLS = [
  "EnterPlanMode",
  "ExitPlanMode",
  "EnterWorktree",
  "ExitWorktree",
] as const

const errorMessage = (cause: unknown) =>
  cause instanceof Error ? cause.message : typeof cause === "string" ? cause : String(cause)

const notStarted = (message: string): AgentRun => {
  const error = new AgentRunError({ message })
  return {
    messages: Stream.fail(error),
    send: () => Effect.void,
    interrupt: Effect.void,
    setModel: () => Effect.fail(error),
    setEffort: () => Effect.fail(error),
    contextUsage: Effect.succeed(undefined),
    planUsage: Effect.succeed(undefined),
  }
}

const quietly = <A, B>(ask: () => Promise<A>, read: (answer: A) => B | undefined) =>
  Effect.tryPromise(ask).pipe(
    Effect.flatMap((answer) => Effect.try(() => read(answer))),
    Effect.timeoutOption("10 seconds"),
    Effect.map(Option.getOrUndefined),
    Effect.orElseSucceed(() => undefined),
  )

const askHumanity = (reason: string) => ({
  hookSpecificOutput: {
    hookEventName: "PreToolUse" as const,
    permissionDecision: "ask" as const,
    permissionDecisionReason: reason,
  },
})

export const permissionGuard =
  (asksFirst: ((toolName: string, input: unknown) => Promise<boolean>) | undefined): HookCallback =>
  async (input) => {
    if (input.hook_event_name !== "PreToolUse") return {}
    if (toolMode(input.tool_name) !== "auto") {
      return askHumanity("Humanity decides this tool by the thread's permissions.")
    }
    if (asksFirst !== undefined && (await asksFirst(input.tool_name, input.tool_input))) {
      return askHumanity("The call names a file this project marks as sensitive.")
    }
    return {}
  }

export const skillShellGuard =
  (
    decide: (request: ToolPermissionRequest, signal: AbortSignal) => Promise<PermissionDecision>,
  ): HookCallback =>
  async (input, _toolUseId, { signal }) => {
    if (input.hook_event_name !== "PreSkillShellCommand") return {}
    const decision = await decide(
      {
        toolName: input.tool_name,
        input: {
          command: input.tool_input.command,
          description: `Part of the ${input.command_name} skill, which runs it as it loads`,
        },
        toolUseId: input.tool_use_id,
      },
      signal,
    )
    if (decision.behavior === "allow") return {}
    return {
      hookSpecificOutput: {
        hookEventName: "PreSkillShellCommand",
        permissionDecision: "deny",
        permissionDecisionReason: decision.message,
      },
    }
  }

const userContent = (message: AgentUserMessage): SDKUserMessage["message"]["content"] => {
  if (message.attachments.length === 0) return message.text
  return [
    ...message.attachments.map((file) => {
      switch (file.kind) {
        case "image":
          return {
            type: "image" as const,
            source: { type: "base64" as const, media_type: file.mediaType, data: file.base64 },
          }
        case "pdf":
          return {
            type: "document" as const,
            title: file.name,
            source: {
              type: "base64" as const,
              media_type: "application/pdf" as const,
              data: file.base64,
            },
          }
        case "text":
          return {
            type: "document" as const,
            title: file.name,
            source: { type: "text" as const, media_type: "text/plain" as const, data: file.text },
          }
      }
    }),
    { type: "text" as const, text: message.text },
  ]
}

const sdkMcpServerConfig = (
  name: string,
  server: AgentExtensions["mcpServers"][string],
): McpServerConfig =>
  server.type === "stdio"
    ? { type: "stdio", command: server.command, args: [...server.args], env: { ...server.env } }
    : {
        type: server.type,
        url: server.url,
        headers: { ...server.headers },
        ...(server.timeoutMs === undefined ? {} : { timeout: server.timeoutMs }),
        ...(name === HUMANITY_MCP_SERVER ? { alwaysLoad: true } : {}),
      }

const startupMcpServers = (extensions: AgentExtensions): Record<string, McpServerConfig> => {
  const humanity = extensions.mcpServers[HUMANITY_MCP_SERVER]
  return humanity === undefined
    ? {}
    : { [HUMANITY_MCP_SERVER]: sdkMcpServerConfig(HUMANITY_MCP_SERVER, humanity) }
}

const dynamicMcpServers = (extensions: AgentExtensions): Record<string, McpServerConfig> =>
  Object.fromEntries(
    Object.entries(extensions.mcpServers)
      .filter(([name]) => name !== HUMANITY_MCP_SERVER)
      .map(([name, server]): [string, McpServerConfig] => [name, sdkMcpServerConfig(name, server)]),
  )

export const AgentRunnerLive = Layer.effect(
  AgentRunner,
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const claude = yield* ClaudeCode
    const codex = yield* Codex
    const runCodex = startCodexRun(codex.connect)
    const startCodex = (options: AgentRunOptions) =>
      Effect.gen(function* () {
        if (options.trustProjectSettings !== true) {
          const problem = yield* codexFoldersIn(spawner, options.cwd).pipe(
            Effect.flatMap((folders) =>
              Effect.promise(() => readCodexProjectSettingsProblem(options.cwd, folders)),
            ),
          )
          if (problem !== undefined) return notStarted(problem)
        }
        return yield* runCodex(options)
      })
    const kiro = yield* Kiro
    const runKiro = startAcpRun(kiro.connect, kiro.profile)
    const startKiro = (options: AgentRunOptions) =>
      Effect.gen(function* () {
        if (options.trustProjectSettings !== true) {
          const problem = yield* kiroFoldersIn(spawner, options.cwd).pipe(
            Effect.flatMap((folders) =>
              Effect.promise(() => readKiroProjectSettingsProblem(options.cwd, folders)),
            ),
          )
          if (problem !== undefined) return notStarted(problem)
        }
        return yield* runKiro(options)
      })
    const antigravity = yield* Antigravity
    const runAntigravity = startAcpRun(antigravity.connect, antigravity.profile)
    const startAntigravity = (options: AgentRunOptions) =>
      Effect.gen(function* () {
        if (options.trustProjectSettings !== true) {
          const problem = yield* antigravityFoldersIn(spawner, options.cwd).pipe(
            Effect.flatMap((folders) =>
              Effect.promise(() => readAntigravityProjectSettingsProblem(options.cwd, folders)),
            ),
          )
          if (problem !== undefined) return notStarted(problem)
        }
        return yield* runAntigravity(options)
      })

    const added = yield* AddedAgents
    const config = yield* ServerConfig
    const startAdded = (options: AgentRunOptions) =>
      Effect.gen(function* () {
        const id = addedAgentIn(options.model)
        if (options.inAutoMode !== true) return notStarted(ONLY_IN_AUTO)
        // What it reads of a repository's own settings is unknown, so any repository counts.
        if (options.trustProjectSettings !== true && !isInsideDir(config.threadsDir, options.cwd)) {
          return notStarted(
            `${added.nameOf(id)} may run what this repository sets up for agents. To use it here, turn on "Use this repository's agent settings" in the project's settings.`,
          )
        }
        const run = yield* startAcpRun(
          added.connect(id),
          added.profile(id),
        )({ ...options, model: addedAgentModel(options.model) })
        return {
          ...run,
          setModel: (model: string | undefined) => run.setModel(addedAgentModel(model)),
        }
      })

    const startClaude = (options: AgentRunOptions) =>
      Effect.gen(function* () {
        const launch = claude.launch()
        if (launch === undefined) return notStarted(notInstalled().reason)
        const settingsProblem =
          options.trustProjectSettings === true
            ? Effect.succeed(undefined)
            : claudeFoldersIn(spawner, options.cwd).pipe(
                Effect.flatMap((folders) =>
                  Effect.promise(() => readClaudeProjectSettingsProblem(options.cwd, folders)),
                ),
              )
        const [problem, asksBeforeSkillShell] = yield* Effect.all(
          [settingsProblem, launchAsksBeforeSkillShell(spawner, launch)],
          { concurrency: 2 },
        )
        if (problem !== undefined) return notStarted(problem)
        const context = yield* Effect.context<never>()
        const runPromise = Effect.runPromiseWith(context)
        const inbox = new Inbox<SDKUserMessage>()

        const canUseTool: CanUseTool = (toolName, input, { signal, toolUseID }) =>
          runPromise(options.canUseTool({ toolName, input, toolUseId: toolUseID }), {
            signal,
          }).then(
            (decision): PermissionResult =>
              decision.behavior === "allow"
                ? { behavior: "allow", updatedInput: decision.updatedInput ?? input }
                : { behavior: "deny", message: decision.message },
            (): PermissionResult => ({
              behavior: "deny",
              message: "The tool call was cancelled before the human decided.",
            }),
          )

        const onElicitation: OnElicitation = (request, { signal, requestId }) =>
          runPromise(
            answerMcpRequest(options, {
              id: requestId,
              server: request.serverName,
              mode: request.mode,
              message: request.message,
              url: request.url,
              schema: request.requestedSchema,
            }),
            { signal },
          ).then(
            (answer): ElicitationResult =>
              answer.action === "accept"
                ? {
                    action: "accept",
                    ...(answer.content === null
                      ? {}
                      : { content: answer.content as NonNullable<ElicitationResult["content"]> }),
                  }
                : { action: "decline" },
            (): ElicitationResult => ({ action: "decline" }),
          )

        const repoServersOff = options.repoServersOff ?? []
        const skillsOff = options.skillsOff ?? []
        const backupModel = claudeBackupModel(options.model)
        const backupNotice = watchForBackup(backupModel)
        const handle = query({
          prompt: inbox,
          options: {
            cwd: options.cwd,
            ...(options.projectConfigRoot === undefined
              ? {}
              : { projectConfigRoot: options.projectConfigRoot }),
            pathToClaudeCodeExecutable: claudeExecutable(launch),
            ...(options.resume === undefined ? {} : { resume: options.resume }),
            ...(options.resume === undefined || options.forkAt === undefined
              ? {}
              : { forkSession: true, resumeSessionAt: options.forkAt }),
            ...(options.model === undefined ? {} : { model: options.model }),
            ...(options.effort === undefined ? {} : { effort: options.effort }),
            permissionMode: "default",
            disallowedTools: [...DISALLOWED_CLAUDE_TOOLS],
            ...(options.ephemeral === true ? { persistSession: false } : {}),
            allowedTools: options.allowedTools.filter((tool) => tool !== "Skill"),
            canUseTool,
            onElicitation,
            perTaskStopAffordance: true,
            agentProgressSummaries: true,
            hooks: {
              PreToolUse: [
                {
                  hooks: [
                    permissionGuard(
                      options.asksFirst === undefined
                        ? undefined
                        : (toolName, input) =>
                            runPromise(
                              options.asksFirst?.(toolName, input) ?? Effect.succeed(false),
                            ),
                    ),
                  ],
                  onFailure: "block",
                },
              ],
              PreSkillShellCommand: [
                {
                  hooks: [
                    skillShellGuard((request, signal) =>
                      runPromise(options.canUseTool(request), { signal }),
                    ),
                  ],
                  timeout: HUMANITY_TOOL_TIMEOUT_MS / 1000,
                  onFailure: "block",
                },
              ],
            },
            ...(asksBeforeSkillShell && repoServersOff.length === 0 && skillsOff.length === 0
              ? {}
              : {
                  settings: {
                    ...(asksBeforeSkillShell ? {} : { disableSkillShellExecution: true }),
                    ...(repoServersOff.length === 0
                      ? {}
                      : { disabledMcpjsonServers: [...repoServersOff] }),
                    ...(skillsOff.length === 0
                      ? {}
                      : {
                          skillOverrides: Object.fromEntries(
                            skillsOff.map((name) => [name, "off" as const]),
                          ),
                        }),
                  },
                  settingsDelivery: "argv",
                }),
            settingSources: ["user", "project"],
            systemPrompt: {
              type: "preset",
              preset: "claude_code",
              append: systemPromptAppend(options.offersOpenThread, options.workspace),
            },
            includePartialMessages: true,
            ...claudeLaunchOptions(),
            ...(backupModel === undefined ? {} : { fallbackModel: backupModel }),
            forwardSubagentText: true,
            promptSuggestions: options.suggestsPrompts === true,
            mcpServers: startupMcpServers(options.extensions),
            ...(options.trustProjectSettings === true ? {} : { strictMcpConfig: true }),
            plugins: options.extensions.plugins.map((path) => ({
              type: "local" as const,
              path,
              skipMcpDiscovery: true,
            })),
            ...(asksBeforeSkillShell && options.extensions.plugins.length > 0
              ? { pluginDelivery: "initialize" as const }
              : {}),
            env: {
              ...claude.environment,
              ...setupVariables("claude-code"),
              ...options.environment,
              ...(options.configDir === undefined ? {} : { CLAUDE_CONFIG_DIR: options.configDir }),
              CLAUDE_AGENT_SDK_CLIENT_APP: `humanity/${APP_VERSION}`,
            },
            stderr: (data) => {
              runPromise(Effect.logDebug("agent stderr", data.trimEnd())).catch(() => {})
            },
          },
        })

        const setMcpServers = (servers: Record<string, McpServerConfig>) =>
          handle.setMcpServers(servers).then(async ({ errors }) => {
            for (const [name, problem] of Object.entries(errors)) {
              await runPromise(options.onServerMissing?.(name, problem) ?? Effect.void)
            }
          })
        const initialDynamic = dynamicMcpServers(options.extensions)
        const initialMcpReady =
          Object.keys(initialDynamic).length === 0
            ? undefined
            : setMcpServers(initialDynamic).catch((cause) => {
                runPromise(
                  Effect.logWarning("initial MCP servers could not be set", errorMessage(cause)),
                ).catch(() => {})
              })
        // A server that does not come up must not keep the message from the agent.
        const waitInitialMcp =
          initialMcpReady === undefined
            ? Effect.void
            : Effect.promise(() => initialMcpReady).pipe(
                Effect.timeoutOption(MCP_WAIT),
                Effect.asVoid,
              )
        const tellCommands = (commands: Parameters<typeof claudeCommands>[0]) =>
          options.onCommands?.(claudeCommands(commands)) ?? Effect.void
        // A run that ends before it answers has nothing to offer, and says so elsewhere.
        handle.supportedCommands().then(
          (commands) => runPromise(tellCommands(commands)).catch(() => {}),
          () => {},
        )
        const waiting = new Set<Deferred.Deferred<void>>()
        const dropped = yield* Queue.unbounded<unknown>()

        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            inbox.end()
            handle.close()
          }),
        )

        return {
          messages: Stream.merge(
            Stream.fromAsyncIterable(
              handle,
              (cause) => new AgentRunError({ message: errorMessage(cause) }),
            ).pipe(
              Stream.tap((message) => {
                if (message.type === "system" && message.subtype === "commands_changed") {
                  return tellCommands(message.commands)
                }
                const notice = backupNotice(message)
                return notice === undefined
                  ? Effect.void
                  : (options.onNotice?.(notice) ?? Effect.void)
              }),
            ),
            Stream.fromQueue(dropped),
            { haltStrategy: "left" },
          ),
          send: (message: AgentUserMessage) =>
            Effect.gen(function* () {
              const stopped = yield* Deferred.make<void>()
              waiting.add(stopped)
              const said = yield* Effect.raceFirst(
                Effect.andThen(waitInitialMcp, withMentions(options.cwd, message)),
                Effect.as(Deferred.await(stopped), undefined),
              ).pipe(Effect.ensuring(Effect.sync(() => waiting.delete(stopped))))
              if (said === undefined) {
                yield* Queue.offer(dropped, STOPPED_BEFORE_START)
                return
              }
              inbox.push({
                type: "user",
                message: { role: "user", content: userContent(said) },
                parent_tool_use_id: null,
              })
            }),
          steering: "inbox" as const,
          steer: (message: AgentUserMessage) =>
            waitInitialMcp.pipe(
              Effect.andThen(withMentions(options.cwd, message)),
              Effect.map((said) => {
                inbox.push({
                  type: "user",
                  message: { role: "user", content: userContent(said) },
                  parent_tool_use_id: null,
                  priority: "next",
                })
                return "submitted" as const
              }),
            ),
          interrupt: Effect.suspend(() => {
            // Claude Code is not at work yet: only the message is taken back.
            if (waiting.size > 0) {
              return Effect.forEach(waiting, (stopped) => Deferred.succeed(stopped, undefined), {
                discard: true,
              })
            }
            return Effect.tryPromise(() => handle.interrupt()).pipe(
              Effect.timeoutOrElse({
                duration: STOP_GRACE,
                orElse: () => Effect.sync(() => handle.close()),
              }),
              Effect.ignore,
            )
          }),
          stopTask: (taskId: string) =>
            Effect.tryPromise({
              try: () => handle.stopTask(taskId),
              catch: (cause) => new AgentRunError({ message: errorMessage(cause) }),
            }),
          setModel: (model: string | undefined) =>
            Effect.tryPromise({
              try: () => handle.setModel(model),
              catch: (cause) => new AgentRunError({ message: errorMessage(cause) }),
            }),
          setEffort: (effort: ReasoningEffort | undefined) =>
            Effect.tryPromise({
              try: () => handle.applyFlagSettings({ effortLevel: effort ?? null }),
              catch: (cause) => new AgentRunError({ message: errorMessage(cause) }),
            }),
          applyExtensions: (extensions: AgentExtensions) =>
            waitInitialMcp.pipe(
              Effect.andThen(
                Effect.tryPromise({
                  try: async () => {
                    await setMcpServers(dynamicMcpServers(extensions))
                    await handle.reloadPlugins()
                  },
                  catch: (cause) => new AgentRunError({ message: errorMessage(cause) }),
                }),
              ),
              Effect.timeoutOrElse({
                duration: EXTENSIONS_TIMEOUT,
                orElse: () =>
                  Effect.fail(
                    new AgentRunError({
                      message: `Claude Code did not take them within ${EXTENSIONS_TIMEOUT}.`,
                    }),
                  ),
              }),
            ),
          contextUsage: quietly(
            () => handle.getContextUsage({ detail: "summary" }),
            (usage): ContextUsage | undefined =>
              usage.maxTokens > 0
                ? { usedTokens: usage.totalTokens, maxTokens: usage.maxTokens }
                : undefined,
          ),
          planUsage: quietly(
            () =>
              handle.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({
                skipBehaviors: true,
              }),
            readPlanUsage,
          ),
        }
      })

    return AgentRunner.of({
      start: (options) => {
        switch (options.provider) {
          case "codex":
            return startCodex(options)
          case "kiro":
            return startKiro(options)
          case "antigravity":
            return startAntigravity(options)
          case "claude-code":
            return startClaude(options)
          case "acp":
            return startAdded(options)
        }
      },
    })
  }),
)
