import { Effect, Schema } from "effect"

const tool = (on: boolean) => Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(on)))

/** The optional tools. One that is off is out of sight and does nothing, and keeps what it saved. */
export const WorkflowPreferences = Schema.Struct({
  proof: tool(false),
  replay: tool(false),
  briefing: tool(false),
  stuck: tool(false),
  limitHandoff: tool(true),
  dictation: tool(true),
  memory: tool(false),
  arena: tool(false),
  visualChecks: tool(false),
  mergeTools: tool(false),
  outcomes: tool(false),
  library: tool(false),
})
export type WorkflowPreferences = typeof WorkflowPreferences.Type
export type WorkflowTool = keyof WorkflowPreferences

export const DEFAULT_WORKFLOW_PREFERENCES: WorkflowPreferences = {
  proof: false,
  replay: false,
  briefing: false,
  stuck: false,
  limitHandoff: true,
  dictation: true,
  memory: false,
  arena: false,
  visualChecks: false,
  mergeTools: false,
  outcomes: false,
  library: false,
}
