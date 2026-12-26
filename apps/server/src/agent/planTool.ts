import {
  Autonomy,
  PLAN_TITLE_LIMIT,
  PLAN_TOOL_NAME,
  PROPOSED_PLAN_LIMIT,
} from "@humanity/contracts"
import { Effect, Option, Schema } from "effect"
import { randomUUID } from "node:crypto"
import type { ToolText } from "../terminal/agentTools.ts"
import type { PermissionDecision } from "./AgentRunner.ts"
import { AUTONOMY_EXPLAINED } from "./instructions.ts"

export const PLAN_TOOL_DEFINITION = {
  name: PLAN_TOOL_NAME,
  title: "Propose a plan",
  description:
    "Shows the human your plan and waits for their decision. Use it when this thread is in Plan first mode and you know what to do, or when the human asks for a plan before you start; never otherwise. They accept it and you start on it, or they say what to change and you send the whole plan again. Write it for the person who decides: what changes and why, the steps in order with the files they touch, how you will check it, and what could go wrong. Keep it as short as the task allows. Settle open questions before you send it, not in it.",
  inputSchema: {
    type: "object",
    properties: {
      title: {
        type: "string",
        maxLength: PLAN_TITLE_LIMIT,
        description:
          "What the plan does, in a few words, such as `Let the reports page pick its dates`.",
      },
      plan: {
        type: "string",
        maxLength: PROPOSED_PLAN_LIMIT,
        description: "The whole plan in markdown, without its title.",
      },
    },
    required: ["title", "plan"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  _meta: { "anthropic/alwaysLoad": true },
}

const decodePlan = Schema.decodeUnknownOption(
  Schema.Struct({
    title: Schema.optional(Schema.NullOr(Schema.String)),
    plan: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(PROPOSED_PLAN_LIMIT)),
  }),
)

export const planTurnedDown = (comment: string | undefined): string =>
  comment
    ? `The human wants the plan changed before you start. They said: ${comment}\nChange the plan and send the whole of it again with ${PLAN_TOOL_NAME}. Change no files until they accept it.`
    : "The human did not accept the plan yet: they want to talk it over in the chat first. Change no files. Briefly say you are listening and wait for their next message."

export const planAccepted = (autonomy: Autonomy, note: string | undefined): string =>
  [
    "The human accepted the plan.",
    ...(note ? [`They added: ${note}`] : []),
    `Permissions from now on: ${AUTONOMY_EXPLAINED[autonomy]}`,
    "Start on it now. If the plan turns out not to hold, stop and say so.",
  ].join("\n")

export interface PlanInput extends Record<string, unknown> {
  readonly title: string
  readonly plan: string
}

export interface PlanToolSource {
  readonly ask: (input: PlanInput, toolUseId: string) => Effect.Effect<PermissionDecision>
  readonly start: (wanted: Autonomy | undefined) => Effect.Effect<Autonomy>
}

const chosenMode = (value: unknown): Autonomy | undefined =>
  Schema.is(Autonomy)(value) && value !== "plan" ? value : undefined

export const makePlanTool =
  (source: PlanToolSource) =>
  (args: unknown, toolUseId?: string): Effect.Effect<ToolText> =>
    Effect.gen(function* () {
      const decoded = decodePlan(args)
      if (Option.isNone(decoded)) {
        return {
          text: `The human saw no plan: pass \`title\` and \`plan\`, the whole plan in markdown, at most ${PROPOSED_PLAN_LIMIT.toLocaleString("en-US")} characters.`,
          isError: true,
        }
      }
      const { plan, title } = decoded.value
      const decision = yield* source.ask(
        { title: title?.trim() ?? "", plan },
        toolUseId ?? `plan-${randomUUID()}`,
      )
      if (decision.behavior === "deny") return { text: decision.message, isError: false }
      const { startIn, note } = decision.updatedInput ?? {}
      const autonomy = yield* source.start(chosenMode(startIn))
      return {
        text: planAccepted(autonomy, typeof note === "string" ? note : undefined),
        isError: false,
      }
    })
