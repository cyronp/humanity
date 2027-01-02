import {
  AgentProvider,
  type Project,
  PROVIDER_NAMES,
  ReasoningEffort,
  type ThreadControlToolName,
} from "@humanity/contracts"
import { Effect, Option, Schema } from "effect"
import { THREAD_CONTROL_TOOL_DEFINITIONS, threadStatusText } from "../agent/threadTools.ts"
import type { SessionService } from "../services/SessionService.ts"
import type { ToolText } from "../terminal/agentTools.ts"
import type { OutsideApps, OutsideAppRecord } from "./OutsideApps.ts"

/** Apps give up on a call after about a minute. */
export const OUTSIDE_MAX_WAIT_MS = 50_000

export const OUTSIDE_INSTRUCTIONS =
  "Humanity runs coding agents in threads on this computer. Open a thread with open_thread, in a project project_list gives, then call thread_result until it stops. You see only the threads you opened. They ask the human in Humanity before they change files or run commands, so a thread can wait for a while: tell the human to answer it there."

export const OutsideThreadRequest = Schema.Struct({
  project_id: Schema.String,
  prompt: Schema.NonEmptyString,
  title: Schema.optional(Schema.NullOr(Schema.String)),
  provider: Schema.optional(Schema.NullOr(AgentProvider)),
  model: Schema.optional(Schema.NullOr(Schema.String)),
  effort: Schema.optional(Schema.NullOr(ReasoningEffort)),
  worktree: Schema.optional(Schema.NullOr(Schema.Boolean)),
})
export type OutsideThreadRequest = typeof OutsideThreadRequest.Type
const decodeRequest = Schema.decodeUnknownOption(OutsideThreadRequest)

const providers = AgentProvider.literals
  .map((provider) => `\`${provider}\` (${PROVIDER_NAMES[provider]})`)
  .join(", ")

export const OUTSIDE_TOOL_DEFINITIONS = [
  {
    name: "project_list",
    title: "List projects",
    description: "Lists the projects in Humanity: each one's id and name.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "open_thread",
    title: "Open a thread",
    description:
      "Opens a thread in a project and starts a coding agent on the prompt. The agent sees nothing of your conversation, so the prompt must stand on its own: the problem, the files involved, what done looks like. Returns the thread's id for thread_result.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: { type: "string", description: "An id from project_list." },
        prompt: { type: "string", description: "The whole task, self-contained." },
        title: { type: "string", description: "Defaults to the prompt's first line." },
        provider: {
          type: "string",
          enum: [...AgentProvider.literals],
          description: `The agent to run: ${providers}.`,
        },
        model: { type: "string", description: "Leave out for the provider's default." },
        effort: { type: "string", enum: [...ReasoningEffort.literals] },
        worktree: {
          type: "boolean",
          description:
            "Start in a git worktree and branch of its own. Leave out to do as the project does.",
        },
      },
      required: ["project_id", "prompt"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "thread_result",
    title: "Wait for a thread",
    description: `Waits for a thread you opened to stop working, then returns how it stopped and its agent's last reply. It waits at most ${OUTSIDE_MAX_WAIT_MS / 1000} seconds; call it again to keep waiting. With \`wait\` false it answers at once.`,
    inputSchema: {
      type: "object",
      properties: {
        thread_id: { type: "string", description: "The id open_thread gave for the thread." },
        wait: { type: "boolean" },
      },
      required: ["thread_id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  ...THREAD_CONTROL_TOOL_DEFINITIONS.map(
    ({ name, title, description, inputSchema, annotations }) => ({
      name,
      title,
      description,
      inputSchema,
      annotations,
    }),
  ),
]

export type OutsideToolName =
  "project_list" | "open_thread" | "thread_result" | ThreadControlToolName

export const isOutsideToolName = (name: string): name is OutsideToolName =>
  OUTSIDE_TOOL_DEFINITIONS.some((tool) => tool.name === name)

export interface OutsideToolsDeps {
  readonly app: OutsideAppRecord
  readonly apps: Pick<OutsideApps["Service"], "opened" | "keepThread">
  readonly projects: Effect.Effect<ReadonlyArray<Project>>
  readonly threads: SessionService["Service"]["outside"]
}

export const makeOutsideTools = ({ app, apps, projects, threads }: OutsideToolsDeps) => {
  const ok = (text: string): ToolText => ({ text, isError: false })
  const fail = (text: string): ToolText => ({ text, isError: true })
  const mine = (thread: { readonly id: string }) => apps.opened(app.id, thread.id)

  const listProjects = Effect.map(projects, (known) =>
    ok(
      known.length === 0
        ? "Humanity has no project yet. The human adds one there."
        : known.map(({ id, name }) => `- ${name} (id: ${id})`).join("\n"),
    ),
  )

  const open = (args: unknown) =>
    Effect.gen(function* () {
      const request = Option.getOrUndefined(decodeRequest(args))
      if (request === undefined || request.prompt.trim() === "") {
        return fail("Pass `project_id`, an id project_list gives, and a `prompt`.")
      }
      const thread = yield* threads.open(app.name, request)
      yield* apps.keepThread(app.id, thread.id)
      return ok(
        `Opened "${thread.title}" (thread_id: ${thread.id}) on ${PROVIDER_NAMES[thread.provider]}. It is ${threadStatusText(thread.status)}. Call thread_result to wait for it.`,
      )
    }).pipe(Effect.catch((error) => Effect.succeed(fail(error.reason))))

  return (tool: OutsideToolName, args: unknown): Effect.Effect<ToolText> => {
    switch (tool) {
      case "project_list":
        return listProjects
      case "open_thread":
        return open(args)
      case "thread_result":
        return threads.result(mine, args)
      default:
        return threads.control(mine, tool, args)
    }
  }
}
