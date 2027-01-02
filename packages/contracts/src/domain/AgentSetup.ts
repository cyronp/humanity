import { Effect, Schema } from "effect"
import { EnvVariable, MAX_ENV_VARIABLES } from "./Environment.ts"
import type { AgentProvider } from "./Provider.ts"

export const MAX_EXTRA_MODELS = 50
export const MAX_LAUNCH_OPTIONS = 4_096

const ModelId = Schema.String.check(
  Schema.isMaxLength(200),
  Schema.isPattern(/^\S+$/, { description: "a model's id, without spaces" }),
)

/** A model the agent takes but does not list, as of a router or a local server. */
export const ExtraModel = Schema.Struct({
  value: ModelId,
  name: Schema.String.check(Schema.isMaxLength(80)),
})
export type ExtraModel = typeof ExtraModel.Type

/** What the human adds to an agent's own start. It can hold keys, so it is never in the database. */
export const AgentSetup = Schema.Struct({
  variables: Schema.Array(EnvVariable).check(Schema.isMaxLength(MAX_ENV_VARIABLES)),
  options: Schema.String.check(Schema.isMaxLength(MAX_LAUNCH_OPTIONS)),
  models: Schema.Array(ExtraModel).check(Schema.isMaxLength(MAX_EXTRA_MODELS)),
  /** What answers while the thread's model is overloaded or unavailable. Claude Code's only. */
  backupModel: Schema.NullOr(ModelId).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type AgentSetup = typeof AgentSetup.Type

export const NO_AGENT_SETUP: AgentSetup = {
  variables: [],
  options: "",
  models: [],
  backupModel: null,
}

/** Words as a shell would part them, without a shell: nothing else in them means anything. */
export const splitWords = (text: string): ReadonlyArray<string> =>
  (text.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map((word) =>
    word.replace(
      /"([^"]*)"|'([^']*)'/g,
      (_, double?: string, single?: string) => double ?? single ?? "",
    ),
  )

export interface LaunchFlag {
  /** Without its dashes. */
  readonly name: string
  readonly values: ReadonlyArray<string>
}

/** The options by name, each with what follows it. */
export const launchFlags = (options: string): ReadonlyArray<LaunchFlag> => {
  const flags: Array<{ name: string; values: Array<string> }> = []
  for (const word of splitWords(options)) {
    if (word.startsWith("-")) {
      const [name = "", ...value] = word.replace(/^-+/, "").split("=")
      flags.push({ name, values: value.length === 0 ? [] : [value.join("=")] })
    } else flags.at(-1)?.values.push(word)
  }
  return flags
}

/** Folders are the one option Claude Code can be given more than once. */
export const CLAUDE_FOLDERS = "add-dir"

// The Agent SDK passes each option by its long name, once, with one value or none.
const claudeCannotTake = (options: string): string | undefined => {
  const short = splitWords(options).find((word) => /^-(?!-)/.test(word))
  if (short !== undefined) return `Write “${short}” in its long form, with two dashes.`
  const flags = launchFlags(options).filter(({ name }) => name !== CLAUDE_FOLDERS)
  const many = flags.find(
    ({ name, values }, index) =>
      values.length > 1 || flags.findIndex((flag) => flag.name === name) !== index,
  )
  return many === undefined
    ? undefined
    : `“--${many.name}” can be there once, with one value. Put a value with spaces in quotes.`
}

// The thread's mode decides what asks, and a plugin or a hook could answer in its place.
const DECIDES_WHAT_ASKS =
  /permission|dangerous|bypass|yolo|approv|sandbox|allowed-?tools|full-auto|trust|hook|plugin|^--?settings?\b|setting-sources/i

const HUMANITY_SETS: Readonly<Partial<Record<AgentProvider, ReadonlySet<string>>>> = {
  "claude-code": new Set([
    "-p",
    "--print",
    "-c",
    "--continue",
    "-r",
    "--resume",
    "--model",
    "--fallback-model",
    "--effort",
    "--session-id",
    "--input-format",
    "--output-format",
    "--sdk-url",
  ]),
  codex: new Set(["-m", "--model", "-C", "--cd"]),
}

// Their short forms, a value glued on or not: Codex's approval and sandbox, Kiro's trust, a yes.
const SHORT_FORMS = /^-[asy]/

/** Why these options can't be used, or nothing when they can. */
export const launchOptionsProblem = (
  provider: AgentProvider,
  options: string,
): string | undefined => {
  const words = splitWords(options)
  const first = words[0]
  if (first !== undefined && !first.startsWith("-")) {
    return `Start with an option, such as --name: “${first}” is not one.`
  }
  // An added agent runs only in Auto mode, whatever its options say.
  if (provider === "acp") return undefined
  for (const word of words) {
    if (DECIDES_WHAT_ASKS.test(word) || (provider !== "claude-code" && SHORT_FORMS.test(word))) {
      return `“${word}” changes what asks you first. The thread's mode does that.`
    }
    const name = word.split("=")[0] ?? word
    if (HUMANITY_SETS[provider]?.has(name) === true) return `Humanity sets “${name}” itself.`
  }
  return provider === "claude-code" ? claudeCannotTake(options) : undefined
}
