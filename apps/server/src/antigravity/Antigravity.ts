import { setupArgs, setupVariables } from "../agent/agentSetup.ts"
import {
  type PlanUsage,
  type PlanWindow,
  type ProviderModel,
  CLI_COMMANDS,
  CLI_INSTALL_URLS,
  CliNotInstalled,
  HUMANITY_MCP_SERVER,
  isReasoningEffort,
  PATCH_TOOL,
} from "@humanity/contracts"
import { Context, Effect, FileSystem, Layer } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { homedir } from "node:os"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import { ServerConfig } from "../ServerConfig.ts"
import { AcpFailed, connectAcp } from "../acp/Connection.ts"
import type { InitializeResponse, ToolCallFields } from "../acp/protocol.ts"
import type { AcpConnect, AcpProfile, AcpRunContext } from "../agent/AcpRunner.ts"
import { systemPromptAppend } from "../agent/instructions.ts"
import { locateCli, parseCliVersion } from "../agent/installedCli.ts"
import { acpPatchFile, acpPath, type NamedTool } from "../agent/normalizeAcp.ts"
import type { PatchFile } from "../agent/normalizeCodex.ts"
import { isInsideDir } from "../paths.ts"
import { isRecord } from "../unknown.ts"
import { runProcess } from "../process.ts"

export const ANTIGRAVITY_PRODUCT = "Antigravity"
export const ANTIGRAVITY_ARGS: ReadonlyArray<string> = ["acp"]
export const ANTIGRAVITY_SUPERVISED_MODE = "default"
const MODE_OPTION = "mode"
const QUESTION_PREFIX = "interaction_"
const PROBE_TIMEOUT = "30 seconds"

export interface AntigravityProbe {
  readonly cliVersion: string | null
  readonly geminiHome: string
  readonly signedIn: boolean
  readonly models: ReadonlyArray<ProviderModel>
}

const stringOf = (record: Record<string, unknown>, keys: ReadonlyArray<string>) => {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === "string") return value
  }
  return undefined
}

export const antigravitySettingsPath = (geminiHome: string): string =>
  join(geminiHome, "antigravity-cli", "settings.json")

const rules = (value: unknown): value is ReadonlyArray<string> =>
  Array.isArray(value) && value.every((rule) => typeof rule === "string")

const inspectSettings = (text: string | undefined) => {
  let settings: unknown
  try {
    settings = JSON.parse(text?.trim() || "{}")
  } catch {
    return undefined
  }
  if (!isRecord(settings)) return undefined
  const permissions = settings["permissions"] ?? {}
  if (!isRecord(permissions)) return undefined
  const allow = permissions["allow"] ?? []
  const ask = permissions["ask"] ?? []
  const deny = permissions["deny"] ?? []
  if (!rules(allow) || !rules(ask) || !rules(deny)) return undefined

  const preset = settings["toolPermission"]
  if (preset !== undefined && typeof preset !== "string") return undefined
  const nonWorkspace = settings["allowNonWorkspaceAccess"]
  if (nonWorkspace !== undefined && typeof nonWorkspace !== "boolean") return undefined
  const conflicts: string[] = []
  if (preset && preset !== "request-review" && preset !== "strict") {
    conflicts.push(`"toolPermission": "${preset}"`)
  }
  if (nonWorkspace === true) {
    conflicts.push('"allowNonWorkspaceAccess": true')
  }
  for (const rule of allow) {
    if (!rule.trim().startsWith("read_file(")) conflicts.push(`the allow rule "${rule}"`)
  }
  return { settings, ask, deny, conflicts }
}

export const antigravitySettingsProblem = (
  text: string | undefined,
  path: string,
): string | undefined => {
  const result = inspectSettings(text)
  if (!result) return `Humanity could not read ${path}.`
  return result.conflicts.length
    ? `Settings in ${path} may skip review because of ${result.conflicts.join(", ")}.`
    : undefined
}

// ACP loads settings from <gemini-dir>/antigravity-cli/<cli_dir_name>.
// Keep the account and conversation store in place. Only redirect the settings
// directory when the user's CLI would answer permissions on Humanity's behalf.
export const antigravityAcpArgs = (
  fs: FileSystem.FileSystem,
  humanityHome: string,
  geminiHome: string,
) =>
  Effect.gen(function* () {
    const root = resolve(geminiHome)
    const args = [...ANTIGRAVITY_ARGS, "--gemini-dir", root]
    const path = antigravitySettingsPath(root)
    const unreadable = new AcpFailed({
      reason: `Humanity could not read the permission settings in ${path}. Check that the file is accessible and contains valid JSON, then retry.`,
    })
    const text = yield* fs
      .readFileString(path)
      .pipe(
        Effect.catch((error) =>
          error.reason._tag === "NotFound" ? Effect.succeed("") : Effect.fail(unreadable),
        ),
      )
    const result = inspectSettings(text)
    if (!result) return yield* unreadable
    const { settings, ask, deny, conflicts } = result
    if (conflicts.length === 0) return args

    const folder = yield* fs.makeTempDirectoryScoped({
      directory: humanityHome,
      prefix: "antigravity-acp-",
    })
    const cliDir = relative(dirname(path), folder)
    if (!cliDir || isAbsolute(cliDir)) {
      return yield* new AcpFailed({
        reason:
          "Antigravity needs its account folder and Humanity data on the same drive to isolate permissions.",
      })
    }
    // Never copy credentials or write to the user's settings. Keep explicit
    // restrictions and account routing while asking for every tool decision.
    const gcp = settings["gcp"]
    const supervised = {
      agentMode: "",
      toolPermission: "strict",
      allowNonWorkspaceAccess: false,
      permissions: { allow: [], ask, deny },
      enableTerminalSandbox: settings["enableTerminalSandbox"],
      modelProvider: settings["modelProvider"],
      model: settings["model"],
      useG1Credits: settings["useG1Credits"],
      customModelsConfig: settings["customModelsConfig"],
      orchestrator: settings["orchestrator"],
      sandboxProxy: settings["sandboxProxy"],
      gcp: isRecord(gcp) ? { project: gcp["project"], location: gcp["location"] } : undefined,
    }
    yield* fs.writeFileString(join(folder, "settings.json"), JSON.stringify(supervised), {
      mode: 0o600,
    })
    return [...args, "--cli_dir_name", cliDir]
  }).pipe(
    Effect.mapError((error) =>
      error instanceof AcpFailed
        ? error
        : new AcpFailed({
            reason:
              "Humanity could not prepare temporary Antigravity settings. Check write access to the Humanity data folder.",
          }),
    ),
  )

const EFFORT_SUFFIX = /^(.+)-(low|medium|high|xhigh|max)$/
const LEVEL_LABEL = /\s*\([^()]+\)$/
const MODEL_LINE = /^([A-Za-z0-9][\w.:/-]*)(?:\t+|\s{2,})(\S.*)$/

export const antigravityModelsFromList = (stdout: string): ReadonlyArray<ProviderModel> => {
  const listed: Array<{ readonly slug: string; readonly label: string }> = []
  for (const line of stdout.split(/\r?\n/)) {
    const match = MODEL_LINE.exec(line.trim())
    if (match !== null) listed.push({ slug: match[1] ?? "", label: (match[2] ?? "").trim() })
  }
  const slugs = new Set(listed.map((model) => model.slug))
  const levels = new Map<string, Array<string>>()
  for (const { slug } of listed) {
    const match = EFFORT_SUFFIX.exec(slug)
    const family = match?.[1]
    if (family === undefined || slugs.has(family)) continue
    levels.set(family, [...(levels.get(family) ?? []), match?.[2] ?? ""])
  }
  const models = new Map<string, ProviderModel>()
  for (const { slug, label } of listed) {
    const family = EFFORT_SUFFIX.exec(slug)?.[1]
    const efforts = family === undefined ? undefined : levels.get(family)
    if (family !== undefined && efforts !== undefined && efforts.length > 1) {
      if (!models.has(family)) {
        models.set(family, {
          value: family,
          displayName: label.replace(LEVEL_LABEL, ""),
          description: `Thinking: ${efforts.join(", ")}`,
          efforts: efforts.filter(isReasoningEffort),
        })
      }
    } else if (!models.has(slug)) {
      models.set(slug, { value: slug, displayName: label, description: "" })
    }
  }
  return [...models.values()]
}

const SIGNED_OUT = /authenticat|unauthenticated|not signed in|sign in|log ?in|credential/i

export const antigravitySignedIn = (output: {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}): boolean | undefined => {
  if (output.exitCode === 0 && antigravityModelsFromList(output.stdout).length > 0) return true
  if (SIGNED_OUT.test(`${output.stdout}\n${output.stderr}`)) return false
  return output.exitCode === 0 ? true : undefined
}

export const antigravityTakesSystemPrompt = (agent: InitializeResponse): boolean => {
  const meta = agent.agentCapabilities?._meta
  const antigravity = isRecord(meta) ? meta["antigravity"] : undefined
  const prompt = isRecord(antigravity) ? antigravity["systemPrompt"] : undefined
  return isRecord(prompt) && prompt["append"] === true
}

const NARRATION = ["toolSummary", "toolAction"]

const withoutNarration = (input: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(input).filter(([key]) => !NARRATION.includes(key)))

const MCP_TITLE = /^Run(?:ning)? mcp_(.+?)\??$/
const MCP_NAME = /^mcp_(.+)$/
const LAZY_MCP_TITLE = /\bcall_mcp_tool\b/

export const antigravityMcpTool = (
  call: ToolCallFields,
  servers: ReadonlyArray<string>,
): NamedTool | undefined => {
  const raw = isRecord(call.rawInput) ? call.rawInput : {}
  if (call.name === "call_mcp_tool" || LAZY_MCP_TITLE.test(call.title ?? "")) {
    const server = stringOf(raw, ["ServerName", "serverName", "server_name"])
    const tool = stringOf(raw, ["ToolName", "toolName", "tool_name"])
    if (server !== undefined && tool !== undefined && servers.includes(server)) {
      const args = raw["Arguments"] ?? raw["arguments"]
      return {
        toolName: `mcp__${server}__${tool}`,
        input: isRecord(args) ? withoutNarration(args) : {},
      }
    }
  }
  const named = [MCP_TITLE.exec(call.title ?? "")?.[1], MCP_NAME.exec(call.name ?? "")?.[1]]
  for (const rest of named) {
    if (rest === undefined) continue
    const server = servers
      .filter((candidate) => rest.startsWith(`${candidate}_`))
      .sort((a, b) => b.length - a.length)[0]
    if (server === undefined) continue
    return {
      toolName: `mcp__${server}__${rest.slice(server.length + 1)}`,
      input: withoutNarration(raw),
    }
  }
  return undefined
}

interface Replacement {
  readonly target: string
  readonly replacement: string
}

const replacementOf = (value: unknown): Replacement | undefined => {
  if (!isRecord(value)) return undefined
  const target = stringOf(value, ["Target", "target", "TargetContent", "target_content"])
  const replacement = stringOf(value, [
    "Replacement",
    "replacement",
    "ReplacementContent",
    "replacement_content",
  ])
  return target === undefined || replacement === undefined ? undefined : { target, replacement }
}

const replacementsOf = (raw: unknown): ReadonlyArray<Replacement> | undefined => {
  if (!isRecord(raw)) return undefined
  const chunks =
    raw["Edits"] ?? raw["edits"] ?? raw["ReplacementChunks"] ?? raw["replacement_chunks"]
  if (Array.isArray(chunks)) {
    const all = chunks.map(replacementOf)
    return all.every((chunk) => chunk !== undefined) && all.length > 0
      ? (all as ReadonlyArray<Replacement>)
      : undefined
  }
  const single = replacementOf(raw)
  return single === undefined ? undefined : [single]
}

const replaceOnce = (text: string, { target, replacement }: Replacement): string | undefined => {
  const crlf = text.includes("\r\n") && !target.includes("\r\n")
  const find = crlf ? target.replaceAll("\n", "\r\n") : target
  const put = crlf ? replacement.replaceAll("\n", "\r\n") : replacement
  if (find === "") return undefined
  const first = text.indexOf(find)
  if (first < 0 || text.indexOf(find, first + 1) >= 0) return undefined
  return text.slice(0, first) + put + text.slice(first + find.length)
}

export const applyReplacements = (
  before: string,
  replacements: ReadonlyArray<Replacement>,
): string | undefined => {
  let text = before
  for (const each of replacements) {
    const next = replaceOnce(text, each)
    if (next === undefined) return undefined
    text = next
  }
  return text
}

export const antigravityEdit = (
  call: ToolCallFields,
  cwd: string,
  readFile: (path: string) => Effect.Effect<string | undefined>,
): Effect.Effect<NamedTool | undefined> =>
  Effect.gen(function* () {
    const raw = isRecord(call.rawInput) ? call.rawInput : {}
    const readInside = (path: string) => {
      const absolute = isAbsolute(path) ? resolve(path) : resolve(cwd, path)
      return isInsideDir(cwd, absolute) ? readFile(absolute) : Effect.succeed(undefined)
    }
    const diffs = (call.content ?? []).filter(
      (part) => part.type === "diff" && typeof part.path === "string" && part.path !== "",
    )
    if (diffs.length === 0) {
      const target = stringOf(raw, [
        "Path",
        "path",
        "TargetFile",
        "target_file",
        "AbsolutePath",
        "absolute_path",
      ])
      const content = stringOf(raw, ["Content", "content", "CodeContent", "code_content"])
      if (target === undefined || target === "" || content === undefined) return undefined
      const path = acpPath(target)
      const before = yield* readInside(path)
      const append = raw["Append"] === true || raw["append"] === true
      const after = append && before !== undefined ? `${before}${content}` : content
      return {
        toolName: PATCH_TOOL,
        input: { changes: [acpPatchFile(path, before, after)] },
      }
    }
    const byPath = new Map<string, Array<(typeof diffs)[number]>>()
    for (const part of diffs) {
      const path = acpPath(part.path ?? "")
      byPath.set(path, [...(byPath.get(path) ?? []), part])
    }
    const replacements = byPath.size === 1 ? replacementsOf(raw) : undefined
    const changes: Array<PatchFile> = []
    for (const [path, parts] of byPath) {
      const before = yield* readInside(path)
      const snippets = () =>
        parts.map((part) => acpPatchFile(path, part.oldText, part.newText ?? ""))
      if (parts.every((part) => part.oldText === null || part.oldText === undefined)) {
        changes.push(acpPatchFile(path, before, parts.at(-1)?.newText ?? ""))
        continue
      }
      if (before === undefined) {
        changes.push(...snippets())
        continue
      }
      const whole = parts.length === 1 && parts[0]?.oldText === before
      const after = whole
        ? (parts[0]?.newText ?? "")
        : ((replacements === undefined ? undefined : applyReplacements(before, replacements)) ??
          applyReplacements(
            before,
            parts.map((part) => ({ target: part.oldText ?? "", replacement: part.newText ?? "" })),
          ))
      if (after === undefined) changes.push(...snippets())
      else changes.push(acpPatchFile(path, before, after))
    }
    return { toolName: PATCH_TOOL, input: { changes } }
  })

const FIVE_HOUR_BUCKET = /(?:^|[\s_-])(5h|five[_ -]?hour|5[_ -]?hour)(?:$|[\s_-])/i
const SEVEN_DAY_BUCKET = /(?:^|[\s_-])(weekly|7d|seven[_ -]?day|7[_ -]?day|week)(?:$|[\s_-])/i

const normalizeReset = (value: unknown): string | null => {
  if (typeof value !== "string" || value.trim() === "") return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null
}

const utilizationFromFraction = (value: unknown): number | undefined => {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined
  const clamped = Math.min(1, Math.max(0, value))
  return Math.round((1 - clamped) * 10_000) / 100
}

interface QuotaBucket {
  readonly label: string
  readonly key: string
  readonly window: PlanWindow
}

const collectBuckets = (value: unknown, fallbackKey = ""): Array<QuotaBucket> => {
  if (Array.isArray(value)) {
    return value.flatMap((entry) => collectBuckets(entry, fallbackKey))
  }
  if (!isRecord(value)) return []
  if (value["disabled"] === true) return []
  const utilization = utilizationFromFraction(
    value["remaining_fraction"] ?? value["remainingFraction"],
  )
  const label =
    stringOf(value, ["display_name", "displayName", "label", "name", "group_name", "groupName"]) ??
    stringOf(value, ["bucket_id", "bucketId", "id", "group_id", "groupId"]) ??
    fallbackKey
  const key = [
    fallbackKey,
    stringOf(value, ["bucket_id", "bucketId", "id", "window", "period", "kind"]),
    label,
  ]
    .filter((part): part is string => part !== undefined && part !== "")
    .join(" ")
  const found: Array<QuotaBucket> = []
  if (utilization !== undefined) {
    found.push({
      label: label || "Quota",
      key,
      window: {
        utilization,
        resetsAt: normalizeReset(value["reset_time"] ?? value["resetTime"]),
      },
    })
  }
  for (const nestedKey of ["quota", "quotas", "buckets", "groups"]) {
    const nested = value[nestedKey]
    if (Array.isArray(nested)) {
      found.push(...collectBuckets(nested, label || fallbackKey))
    } else if (isRecord(nested)) {
      for (const [entryKey, entry] of Object.entries(nested)) {
        found.push(...collectBuckets(entry, entryKey))
      }
    }
  }
  return found
}

const pickHigher = (current: PlanWindow | null, next: PlanWindow): PlanWindow =>
  current === null || next.utilization > current.utilization ? next : current

export const antigravityPlanUsage = (stdout: string): PlanUsage | undefined => {
  const trimmed = stdout.replace(/^\uFEFF/, "").trim()
  if (trimmed === "") return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return undefined
  }
  if (isRecord(parsed) && "command" in parsed) {
    const command = parsed["command"]
    if (parsed["status"] !== "SUCCESS" || !isRecord(command) || command["name"] !== "usage")
      return undefined
    const data = command["data"]
    if (!isRecord(data) || !Array.isArray(data["groups"])) return undefined
    const models: Array<PlanUsage["models"][number]> = []
    for (const group of data["groups"]) {
      if (!isRecord(group) || !Array.isArray(group["buckets"]) || group["disabled"] === true)
        continue
      for (const bucket of group["buckets"]) {
        if (!isRecord(bucket) || bucket["disabled"] === true) continue
        const utilization = utilizationFromFraction(bucket["remaining_fraction"])
        if (utilization === undefined) continue
        const id = stringOf(bucket, ["id"]) ?? ""
        const family =
          stringOf(group, ["name"])
            ?.trim()
            .replace(/ models$/i, "") ||
          (id.startsWith("gemini-")
            ? "Gemini"
            : id.startsWith("3p-")
              ? "Claude and GPT"
              : "Antigravity")
        const period = stringOf(bucket, ["window"])
        const interval =
          period === "5h"
            ? "5-hour"
            : period === "weekly"
              ? "7-day"
              : period || stringOf(bucket, ["name"]) || id
        models.push({
          name: [family, interval, "limit"].filter(Boolean).join(" "),
          utilization,
          resetsAt: normalizeReset(bucket["reset_time"]),
        })
      }
    }
    return models.length === 0 ? undefined : { fiveHour: null, sevenDay: null, models }
  }
  const buckets = collectBuckets(parsed)
  if (buckets.length === 0) return undefined
  let fiveHour: PlanWindow | null = null
  let sevenDay: PlanWindow | null = null
  const models: Array<PlanUsage["models"][number]> = []
  const seenModels = new Set<string>()
  for (const bucket of buckets) {
    const isFiveHour = FIVE_HOUR_BUCKET.test(bucket.key)
    const isSevenDay = SEVEN_DAY_BUCKET.test(bucket.key)
    if (isFiveHour) fiveHour = pickHigher(fiveHour, bucket.window)
    else if (isSevenDay) sevenDay = pickHigher(sevenDay, bucket.window)
    if (!seenModels.has(bucket.label) && (!isFiveHour && !isSevenDay ? true : buckets.length > 2)) {
      seenModels.add(bucket.label)
      models.push({ name: bucket.label, ...bucket.window })
    }
  }
  return { fiveHour, sevenDay, models }
}

export const antigravityProfile =
  (
    readFile: (path: string) => Effect.Effect<string | undefined>,
    planUsage?: (geminiHome?: string) => Effect.Effect<PlanUsage | undefined, AcpFailed>,
  ) =>
  (run: AcpRunContext): AcpProfile => ({
    product: ANTIGRAVITY_PRODUCT,
    settings: [{ id: MODE_OPTION, value: ANTIGRAVITY_SUPERVISED_MODE }],
    mode: ANTIGRAVITY_SUPERVISED_MODE,
    steerPrompt: true,
    sessionMeta: (agent) => {
      const antigravity: Record<string, unknown> = {}
      if (run.mcpServers.includes(HUMANITY_MCP_SERVER)) {
        antigravity["eagerMcpServers"] = [HUMANITY_MCP_SERVER]
      }
      if (antigravityTakesSystemPrompt(agent)) {
        antigravity["systemPrompt"] = {
          append: systemPromptAppend(run.offersOpenThread, run.workspace),
        }
      }
      return Object.keys(antigravity).length === 0 ? undefined : { antigravity }
    },
    forkMeta: (messageId) => ({ jetbrains: { air: { fork: { messageId } } } }),
    instructionsInPrompt: (agent) =>
      antigravityTakesSystemPrompt(agent)
        ? undefined
        : systemPromptAppend(run.offersOpenThread, run.workspace),
    question: (call) => call.toolCallId.startsWith(QUESTION_PREFIX),
    ...(planUsage === undefined
      ? {}
      : {
          planUsage: () => planUsage(run.configDir).pipe(Effect.orElseSucceed(() => undefined)),
        }),
    toolCall: (call) =>
      Effect.gen(function* () {
        const mcp = antigravityMcpTool(call, run.mcpServers)
        if (mcp !== undefined) return mcp
        return call.kind === "edit" ? yield* antigravityEdit(call, run.cwd, readFile) : undefined
      }),
  })

export class Antigravity extends Context.Service<
  Antigravity,
  {
    readonly executable: () => string
    readonly home: string
    readonly connect: AcpConnect
    readonly profile: (run: AcpRunContext) => AcpProfile
    readonly probe: (geminiHome?: string) => Effect.Effect<AntigravityProbe, AcpFailed>
    readonly planUsage: (geminiHome?: string) => Effect.Effect<PlanUsage | undefined, AcpFailed>
  }
>()("humanity/Antigravity") {
  static readonly layer = Layer.effect(
    Antigravity,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const fs = yield* FileSystem.FileSystem
      const config = yield* ServerConfig
      const env = Object.fromEntries(
        Object.entries(process.env).filter(
          (entry): entry is [string, string] => entry[1] !== undefined,
        ),
      )
      const home = env["GEMINI_HOME"] ?? join(homedir(), ".gemini")
      const launch = () => locateCli(CLI_COMMANDS.antigravity)
      const executable = () => launch()?.path ?? CLI_COMMANDS.antigravity
      const notInstalled = () =>
        new AcpFailed({
          reason: new CliNotInstalled({
            product: ANTIGRAVITY_PRODUCT,
            command: CLI_COMMANDS.antigravity,
            installUrl: CLI_INSTALL_URLS.antigravity,
          }).message,
        })
      const forcedEnv = (geminiHome: string | undefined): Record<string, string> => ({
        AGY_CLI_DISABLE_AUTO_UPDATE: "1",
        ...(geminiHome === undefined
          ? {}
          : {
              GEMINI_HOME: geminiHome,
              AGY_ACP_FORCE_FILE_STORAGE: "1",
              AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1",
            }),
      })
      const envFor = (geminiHome: string | undefined) => ({
        ...env,
        ...setupVariables("antigravity"),
        ...forcedEnv(geminiHome),
      })

      const readFile = (path: string) =>
        fs.readFileString(path).pipe(Effect.orElseSucceed(() => undefined))

      const connect: AcpConnect = (options) =>
        Effect.gen(function* () {
          const found = launch()
          if (found === undefined) return yield* notInstalled()
          const args = yield* antigravityAcpArgs(fs, config.home, options.configDir ?? home)
          return yield* connectAcp({
            product: ANTIGRAVITY_PRODUCT,
            executable: found.command,
            args: [...found.args, ...args, ...setupArgs("antigravity")],
            cwd: options.cwd,
            env: {
              ...env,
              ...setupVariables("antigravity"),
              ...options.environment,
              ...forcedEnv(options.configDir),
            },
            onRequest: options.onRequest,
            onNotification: options.onNotification,
          })
        }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner))

      const cli = (geminiHome: string | undefined, args: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          const found = launch()
          if (found === undefined) return yield* notInstalled()
          return yield* runProcess(
            spawner,
            ChildProcess.make(found.command, [...found.args, ...args], {
              env: envFor(geminiHome),
              stdin: "ignore",
            }),
          )
        }).pipe(
          Effect.mapError((cause) =>
            cause instanceof AcpFailed
              ? cause
              : new AcpFailed({ reason: `Antigravity could not be started: ${String(cause)}` }),
          ),
          Effect.timeoutOrElse({
            duration: PROBE_TIMEOUT,
            orElse: () =>
              Effect.fail(
                new AcpFailed({ reason: `Antigravity did not answer within ${PROBE_TIMEOUT}.` }),
              ),
          }),
        )

      const probe = (geminiHome?: string) =>
        Effect.gen(function* () {
          const [version, listed] = yield* Effect.all(
            [cli(geminiHome, ["--version"]), cli(geminiHome, ["models"])],
            { concurrency: 2 },
          )
          const signedIn = antigravitySignedIn(listed)
          if (signedIn === undefined) {
            const said = (listed.stderr.trim() || listed.stdout.trim()).slice(0, 300)
            return yield* new AcpFailed({
              reason: `Antigravity did not list its models (agy models).${said === "" ? "" : `\n${said}`}`,
            })
          }
          return {
            cliVersion: parseCliVersion(`${version.stdout}\n${version.stderr}`) ?? null,
            geminiHome: geminiHome ?? home,
            signedIn,
            models: signedIn ? antigravityModelsFromList(listed.stdout) : [],
          } satisfies AntigravityProbe
        })

      const planUsage = (geminiHome?: string) =>
        Effect.gen(function* () {
          const ran = yield* cli(geminiHome, ["usage", "--json"])
          if (ran.exitCode !== 0) return undefined
          return antigravityPlanUsage(ran.stdout)
        })

      return {
        executable,
        home,
        connect,
        profile: antigravityProfile(readFile, planUsage),
        probe,
        planUsage,
      }
    }),
  )

  static readonly layerTest = (
    options: {
      readonly probe?: Antigravity["Service"]["probe"]
      readonly planUsage?: Antigravity["Service"]["planUsage"]
    } = {},
  ) => {
    const unused = new AcpFailed({ reason: "Antigravity is not used by this test." })
    return Layer.succeed(Antigravity, {
      executable: () => "agy",
      home: "/home/me/.gemini",
      connect: () => Effect.fail(unused),
      profile: antigravityProfile(() => Effect.succeed(undefined)),
      probe: options.probe ?? (() => Effect.fail(unused)),
      planUsage: options.planUsage ?? (() => Effect.succeed(undefined)),
    })
  }
}
