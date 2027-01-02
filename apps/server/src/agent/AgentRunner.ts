import type {
  AgentCommand,
  AgentProvider,
  ContextUsage,
  PlanUsage,
  ReasoningEffort,
} from "@humanity/contracts"
import { Context, type Effect, Schema, type Scope, type Stream } from "effect"

export type PermissionDecision =
  | {
      readonly behavior: "allow"
      readonly updatedInput?: Record<string, unknown>
    }
  | { readonly behavior: "deny"; readonly message: string }

export interface ToolPermissionRequest {
  readonly toolName: string
  readonly input: Record<string, unknown>
  readonly toolUseId: string
}

export type AgentMcpServer =
  | {
      readonly type: "stdio"
      readonly command: string
      readonly args: ReadonlyArray<string>
      readonly env: Readonly<Record<string, string>>
    }
  | {
      readonly type: "http" | "sse"
      readonly url: string
      readonly headers: Readonly<Record<string, string>>
      readonly timeoutMs?: number | undefined
    }

export type RemoteMcpServer = Exclude<AgentMcpServer, { readonly type: "stdio" }>

export interface AgentExtensions {
  readonly mcpServers: Readonly<Record<string, AgentMcpServer>>
  readonly plugins: ReadonlyArray<string>
}

export interface AgentRunOptions {
  readonly provider: AgentProvider
  readonly cwd: string
  readonly configDir: string | undefined
  readonly environment?: Readonly<Record<string, string>> | undefined
  readonly resume: string | undefined
  readonly forkAt?: string | undefined
  readonly model: string | undefined
  readonly effort: ReasoningEffort | undefined
  readonly extensions: AgentExtensions
  readonly allowedTools: ReadonlyArray<string>
  /** Servers of the repository's own `.mcp.json` the agent must not start by itself. */
  readonly repoServersOff?: ReadonlyArray<string> | undefined
  /** Skills the agent reads itself and must leave out, by name. */
  readonly skillsOff?: ReadonlyArray<string> | undefined
  readonly offersOpenThread: boolean
  readonly workspace?: string | undefined
  readonly projectConfigRoot?: string | undefined
  readonly trustProjectSettings?: boolean | undefined
  /** The thread is in Auto mode, the only one an agent that can't be made to ask runs in. */
  readonly inAutoMode?: boolean | undefined
  readonly ephemeral?: boolean | undefined
  readonly suggestsPrompts?: boolean | undefined
  readonly canUseTool: (request: ToolPermissionRequest) => Effect.Effect<PermissionDecision>
  readonly onNotice?: ((text: string) => Effect.Effect<void>) | undefined
  /** A server of `extensions` this agent goes without, and why. */
  readonly onServerMissing?: ((name: string, problem: string) => Effect.Effect<void>) | undefined
  /** The commands of its own that it takes now, each time they change. */
  readonly onCommands?: ((commands: ReadonlyArray<AgentCommand>) => Effect.Effect<void>) | undefined
  readonly asksFirst?: ((toolName: string, input: unknown) => Effect.Effect<boolean>) | undefined
}

export type AgentImageMediaType = "image/png" | "image/jpeg" | "image/gif" | "image/webp"

export type AgentAttachment =
  | {
      readonly kind: "image"
      readonly name: string
      readonly mediaType: AgentImageMediaType
      readonly base64: string
    }
  | { readonly kind: "pdf"; readonly name: string; readonly base64: string }
  | { readonly kind: "text"; readonly name: string; readonly text: string }

export interface AgentUserMessage {
  readonly text: string
  readonly attachments: ReadonlyArray<AgentAttachment>
  readonly mentions?: ReadonlyArray<string>
}

export interface AgentRun {
  readonly messages: Stream.Stream<unknown, AgentRunError>
  readonly send: (message: AgentUserMessage) => Effect.Effect<void>
  readonly steering?: "native" | "inbox" | "concurrent"
  readonly steer?:
    | ((
        message: AgentUserMessage,
      ) => Effect.Effect<"accepted" | "submitted" | "providerQueued" | "rejected">)
    | undefined
  readonly interrupt: Effect.Effect<void>
  readonly stopTask?: ((taskId: string) => Effect.Effect<void, AgentRunError>) | undefined
  readonly setModel: (model: string | undefined) => Effect.Effect<void, AgentRunError>
  readonly setEffort: (effort: ReasoningEffort | undefined) => Effect.Effect<void, AgentRunError>
  /** Absent where the agent takes its servers only when its conversation is opened. */
  readonly applyExtensions?:
    ((extensions: AgentExtensions) => Effect.Effect<void, AgentRunError>) | undefined
  readonly contextUsage: Effect.Effect<ContextUsage | undefined>
  readonly planUsage: Effect.Effect<PlanUsage | undefined>
}

export class AgentRunError extends Schema.TaggedError<AgentRunError>()("AgentRunError", {
  message: Schema.String,
}) {}

export class AgentRunner extends Context.Service<
  AgentRunner,
  {
    readonly start: (options: AgentRunOptions) => Effect.Effect<AgentRun, never, Scope.Scope>
  }
>()("humanity/AgentRunner") {}
