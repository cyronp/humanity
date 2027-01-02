import { Option, Schema } from "effect"
import { decode } from "../unknown.ts"

const Words = Schema.Record(Schema.String, Schema.String)
const decodeMethod = decode(
  Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    description: Schema.optional(Schema.NullOr(Schema.String)),
    type: Schema.optional(Schema.NullOr(Schema.String)),
    args: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
    env: Schema.optional(
      Schema.NullOr(
        Schema.Union([
          Words,
          Schema.Array(Schema.Struct({ name: Schema.String, value: Schema.String })),
        ]),
      ),
    ),
  }),
)

export interface SignInWay {
  readonly id: string
  readonly name: string
  readonly description: string
  /** What its own command takes to sign in, in a terminal. The agent does the rest without one. */
  readonly terminal?: {
    readonly args: ReadonlyArray<string>
    readonly env: Readonly<Record<string, string>>
  }
}

/** How the agent can be signed in. A key it reads from a variable is not one: that is its setup. */
export const signInWays = (
  methods: ReadonlyArray<unknown> | null | undefined,
): ReadonlyArray<SignInWay> =>
  (methods ?? []).flatMap((method) => {
    const found = Option.getOrUndefined(decodeMethod(method))
    if (found === undefined) return []
    const { id, name, description, type, args, env } = found
    const way = { id, name, description: description ?? "" }
    switch (type ?? "agent") {
      case "agent":
        return [way]
      case "terminal":
        return [
          {
            ...way,
            terminal: {
              args: args ?? [],
              env: Array.isArray(env)
                ? Object.fromEntries(env.map((each) => [each.name, each.value]))
                : ((env ?? {}) as Readonly<Record<string, string>>),
            },
          },
        ]
      default:
        return []
    }
  })
