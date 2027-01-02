import { Schema } from "effect"

/** A command of the agent's own: a message that starts with its name and nothing before it. */
export const AgentCommand = Schema.Struct({
  /** Without the slash. */
  name: Schema.String,
  description: Schema.String,
  /** What can follow the name, as the agent puts it. */
  hint: Schema.String,
})
export type AgentCommand = typeof AgentCommand.Type

/** The one of `commands` that this message runs. */
export const commandIn = (
  text: string,
  commands: ReadonlyArray<AgentCommand>,
): AgentCommand | undefined => {
  const name = /^\/(\S+)(?=\s|$)/.exec(text)?.[1]
  return name === undefined ? undefined : commands.find((command) => command.name === name)
}
