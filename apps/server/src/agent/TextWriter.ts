import { query } from "@anthropic-ai/claude-agent-sdk"
import { type ReasoningEffort, WritingUnavailable } from "@humanity/contracts"
import { Context, Effect, Layer } from "effect"
import { ClaudeCode, claudeExecutable, notInstalled } from "../claude/ClaudeCode.ts"
import { WRITER_INSTRUCTIONS } from "./writing.ts"

export interface WriteRequest {
  readonly prompt: string
  readonly cwd: string
  readonly configDir: string | undefined
  readonly model: string | undefined
  readonly effort: ReasoningEffort | undefined
}

const reason = (cause: unknown) =>
  cause instanceof Error ? cause.message : typeof cause === "string" ? cause : String(cause)

const askClaude = async (
  request: WriteRequest,
  executable: string,
  environment: Record<string, string>,
  signal: AbortSignal,
): Promise<string> => {
  const controller = new AbortController()
  signal.addEventListener("abort", () => controller.abort())
  const handle = query({
    prompt: request.prompt,
    options: {
      abortController: controller,
      cwd: request.cwd,
      pathToClaudeCodeExecutable: executable,
      ...(request.model === undefined ? {} : { model: request.model }),
      ...(request.effort === undefined ? {} : { effort: request.effort }),
      tools: [],
      allowedTools: [],
      permissionMode: "default",
      canUseTool: async () => ({
        behavior: "deny",
        message: "No tools: answer with the text only.",
      }),
      settingSources: [],
      persistSession: false,
      maxTurns: 1,
      systemPrompt: WRITER_INSTRUCTIONS,
      env: {
        ...environment,
        ...(request.configDir === undefined ? {} : { CLAUDE_CONFIG_DIR: request.configDir }),
        CLAUDE_AGENT_SDK_CLIENT_APP: "humanity/0.1.0",
      },
    },
  })
  let text: string | undefined
  let failure: string | undefined
  for await (const message of handle) {
    if (message.type !== "result") continue
    if (message.subtype === "success" && !message.is_error) text = message.result
    else failure = `Claude Code stopped: ${message.subtype}.`
  }
  if (text === undefined || text.trim() === "") {
    throw new Error(failure ?? "Claude Code answered nothing.")
  }
  return text
}

export class TextWriter extends Context.Service<
  TextWriter,
  {
    readonly write: (request: WriteRequest) => Effect.Effect<string, WritingUnavailable>
  }
>()("humanity/TextWriter") {
  static readonly layer = Layer.effect(
    TextWriter,
    Effect.gen(function* () {
      const claude = yield* ClaudeCode

      const write = (request: WriteRequest) =>
        Effect.gen(function* () {
          const launch = claude.launch()
          if (launch === undefined) {
            return yield* new WritingUnavailable({
              reason: `Writing it needs Claude Code. ${notInstalled().reason}`,
            })
          }
          return yield* Effect.tryPromise({
            try: (signal) =>
              askClaude(request, claudeExecutable(launch), claude.environment, signal),
            catch: (cause) => new WritingUnavailable({ reason: reason(cause) }),
          })
        }).pipe(
          Effect.timeoutOrElse({
            duration: "2 minutes",
            orElse: () =>
              Effect.fail(
                new WritingUnavailable({ reason: "Claude Code took too long to answer." }),
              ),
          }),
        )

      return TextWriter.of({ write })
    }),
  )

  static readonly layerTest = (answer: (request: WriteRequest) => string) =>
    Layer.succeed(
      TextWriter,
      TextWriter.of({ write: (request) => Effect.sync(() => answer(request)) }),
    )
}
