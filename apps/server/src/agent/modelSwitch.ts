import { Option, Schema } from "effect"
import { decode } from "../unknown.ts"

const decodeInit = decode(
  Schema.Struct({
    type: Schema.Literal("system"),
    subtype: Schema.Literal("init"),
    model: Schema.String,
  }),
)
const decodeAnswer = decode(
  Schema.Struct({
    type: Schema.Literal("assistant"),
    parent_tool_use_id: Schema.Null,
    message: Schema.Struct({ model: Schema.String }),
  }),
)

const plain = (model: string) => model.toLowerCase().replace(/\[.*\]$/, "")

// A thread names a model by its alias ("sonnet"), its id, or its id with a date.
const isModel = (answered: string, named: string) => plain(answered).includes(plain(named))

/** Claude Code does not say when its backup steps in, so this tells it by the model that answers. */
export const watchForBackup = (
  backup: string | undefined,
): ((message: unknown) => string | undefined) => {
  let wanted: string | undefined
  let told = false
  return (message) => {
    if (backup === undefined) return undefined
    const init = decodeInit(message)
    if (Option.isSome(init)) {
      wanted = init.value.model
      return undefined
    }
    const answered = Option.getOrUndefined(decodeAnswer(message))?.message.model
    if (answered === undefined || wanted === undefined) return undefined
    const steppedIn = isModel(answered, backup) && !isModel(answered, wanted)
    const tell = steppedIn && !told
    if (steppedIn || isModel(answered, wanted)) told = steppedIn
    return tell
      ? `${wanted} is overloaded or unavailable, so your backup model ${answered} answers for now.`
      : undefined
  }
}
