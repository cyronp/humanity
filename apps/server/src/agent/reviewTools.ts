import {
  AGENT_COMMENT_LIMITS,
  type AgentComment,
  type FileDiff,
  plural,
  type ReviewToolName,
} from "@humanity/contracts"
import { toDiffLines } from "@humanity/diff"
import { Effect, Option, Schema } from "effect"
import type { ToolText } from "../terminal/agentTools.ts"

const SHARED = {
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  _meta: { "anthropic/alwaysLoad": true },
} as const

export const REVIEW_TOOL_DEFINITIONS = [
  {
    name: "comment_on_changes",
    title: "Comment on the changes",
    description:
      "Leaves comments on lines of this thread's changes: its uncommitted files and its branch's commits. The human reads each one on its line in Source control, and answers or dismisses it; the comments stay in Humanity and never go to the forge. Use it when the human asks you to review the changes: read them first, then leave one comment per problem, on the line it is about, saying what goes wrong and what you would do instead. No praise, and no summary of what the code does. Give your overall view in your reply, without repeating the comments.",
    inputSchema: {
      type: "object",
      properties: {
        comments: {
          type: "array",
          minItems: 1,
          maxItems: AGENT_COMMENT_LIMITS.perCall,
          items: {
            type: "object",
            properties: {
              path: { type: "string", description: "The file, relative to your folder." },
              line: {
                type: "integer",
                minimum: 1,
                description:
                  "A line that changed, or one right next to it: its number in the file as it is now, or in the old version for a removed line.",
              },
              removed: {
                type: "boolean",
                description: "true when the comment is about a line that the changes removed.",
              },
              body: {
                type: "string",
                maxLength: AGENT_COMMENT_LIMITS.body,
                description: "The comment, short, in markdown.",
              },
            },
            required: ["path", "line", "body"],
            additionalProperties: false,
          },
        },
      },
      required: ["comments"],
      additionalProperties: false,
    },
    ...SHARED,
  },
  {
    name: "resolve_comments",
    title: "Resolve your comments",
    description:
      "Takes comments you left with comment_on_changes off the changes, once they no longer apply: you fixed what they say, or they were wrong. With no ids it only lists the comments still there.",
    inputSchema: {
      type: "object",
      properties: {
        ids: {
          type: "array",
          items: { type: "string" },
          description: "The ids comment_on_changes gave.",
        },
      },
      additionalProperties: false,
    },
    ...SHARED,
  },
]

const Asked = Schema.Struct({
  path: Schema.NonEmptyString,
  line: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  removed: Schema.optional(Schema.NullOr(Schema.Boolean)),
  body: Schema.String.check(Schema.isMaxLength(AGENT_COMMENT_LIMITS.body)),
})
type Asked = typeof Asked.Type

const decodeComments = Schema.decodeUnknownOption(
  Schema.Struct({
    comments: Schema.NonEmptyArray(Asked).check(Schema.isMaxLength(AGENT_COMMENT_LIMITS.perCall)),
  }),
)
const decodeIds = Schema.decodeUnknownOption(
  Schema.Struct({ ids: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))) }),
)

export type ReviewScope = AgentComment["scope"]

export interface ReviewedChanges {
  readonly scope: ReviewScope
  readonly files: ReadonlyArray<FileDiff>
}

export interface ReviewToolsSource {
  readonly folder: string
  readonly changes: Effect.Effect<ReadonlyArray<ReviewedChanges>, string>
  readonly list: Effect.Effect<ReadonlyArray<AgentComment>>
  readonly add: (
    comments: ReadonlyArray<Omit<AgentComment, "id" | "provider" | "createdAt">>,
  ) => Effect.Effect<ReadonlyArray<AgentComment>>
  readonly remove: (ids: ReadonlyArray<string>) => Effect.Effect<void>
}

const ok = (text: string): ToolText => ({ text, isError: false })
const fail = (text: string): ToolText => ({ text, isError: true })

const slashed = (path: string) => path.replaceAll("\\", "/")

export const relativeTo = (folder: string, path: string): string => {
  const root = slashed(folder).replace(/\/+$/, "")
  const asked = slashed(path.trim())
  const inside = asked.toLowerCase().startsWith(`${root.toLowerCase()}/`)
  return (inside ? asked.slice(root.length + 1) : asked).replace(/^(?:\.\/)+/, "")
}

const linesOf = (file: FileDiff, side: AgentComment["side"]): ReadonlyMap<number, string> =>
  new Map(
    file.hunks.flatMap((hunk) =>
      toDiffLines(hunk).flatMap((row): ReadonlyArray<readonly [number, string]> => {
        const number =
          side === "new" ? row.newNumber : row.kind === "remove" ? row.oldNumber : undefined
        return number === undefined ? [] : [[number, row.text]]
      }),
    ),
  )

const rangesOf = (numbers: Iterable<number>): string => {
  const ranges: Array<[number, number]> = []
  for (const number of [...numbers].sort((a, b) => a - b)) {
    const last = ranges.at(-1)
    if (last !== undefined && number === last[1] + 1) last[1] = number
    else ranges.push([number, number])
  }
  return ranges.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`)).join(", ")
}

type Placed =
  | { readonly _tag: "On"; readonly scope: ReviewScope; readonly lineText: string }
  | { readonly _tag: "Off"; readonly reason: string }

const place = (
  changes: ReadonlyArray<ReviewedChanges>,
  path: string,
  { line, removed }: Asked,
): Placed => {
  const side = removed === true ? "old" : "new"
  const versions = changes.flatMap(({ scope, files }) =>
    files.filter((file) => file.filePath === path).map((file) => ({ scope, file })),
  )
  if (versions.length === 0) return { _tag: "Off", reason: `${path} has no changes` }
  const covered = new Set<number>()
  for (const { scope, file } of versions) {
    const lines = linesOf(file, side)
    const lineText = lines.get(line)
    if (lineText !== undefined) return { _tag: "On", scope, lineText }
    for (const number of lines.keys()) covered.add(number)
  }
  const what = side === "old" ? "removed lines" : "lines"
  return {
    _tag: "Off",
    reason:
      covered.size === 0
        ? `${path} has no ${what} to comment on`
        : `${path} line ${line} is not in the changes, which show ${what} ${rangesOf(covered)}`,
  }
}

const placeOf = ({ path, line, side }: Pick<AgentComment, "path" | "line" | "side">) =>
  `${path}:${line}${side === "old" ? " (removed line)" : ""}`

const EXCERPT = 100

const excerpt = (body: string) => {
  const line = body.trim().split("\n")[0] ?? ""
  return line.length > EXCERPT ? `${line.slice(0, EXCERPT)}…` : line
}

const listing = (comments: ReadonlyArray<AgentComment>) =>
  comments.map((comment) => `[${comment.id}] ${placeOf(comment)}: ${excerpt(comment.body)}`)

export const makeReviewTools = (source: ReviewToolsSource) => {
  const comment = (args: unknown) =>
    Effect.gen(function* () {
      const decoded = decodeComments(args)
      if (Option.isNone(decoded)) {
        return fail(
          `No comment was left: pass 1 to ${AGENT_COMMENT_LIMITS.perCall} \`comments\`, each with a \`path\`, a \`line\` and a \`body\` of at most ${AGENT_COMMENT_LIMITS.body.toLocaleString("en-US")} characters.`,
        )
      }
      const changes = yield* source.changes
      const there = yield* source.list
      const left: Array<Omit<AgentComment, "id" | "provider" | "createdAt">> = []
      const off: Array<string> = []
      for (const asked of decoded.value.comments) {
        const path = relativeTo(source.folder, asked.path)
        const body = asked.body.trim()
        const side = asked.removed === true ? "old" : "new"
        const placed = place(changes, path, asked)
        if (placed._tag === "Off") {
          off.push(placed.reason)
          continue
        }
        if (body === "") {
          off.push(`${placeOf({ path, line: asked.line, side })} has an empty body`)
          continue
        }
        const known = [...there, ...left].some(
          (each) =>
            each.path === path &&
            each.side === side &&
            each.line === asked.line &&
            each.body === body,
        )
        if (known) continue
        if (there.length + left.length >= AGENT_COMMENT_LIMITS.perThread) {
          off.push(
            `${placeOf({ path, line: asked.line, side })}: the thread already has ${AGENT_COMMENT_LIMITS.perThread} comments; resolve some first`,
          )
          continue
        }
        const { scope, lineText } = placed
        left.push({ scope, path, side, line: asked.line, lineText, body })
      }
      const added = yield* source.add(left)
      const text = [
        ...(added.length === 0
          ? off.length === 0
            ? ["Those comments are already on the changes."]
            : ["No comment was left."]
          : [
              `Left ${plural(added.length, "comment")} on the changes. The human sees them in Source control:`,
              ...added.map((each) => `[${each.id}] ${placeOf(each)}`),
            ]),
        ...(off.length === 0 ? [] : ["Not left:", ...off.map((reason) => `- ${reason}`)]),
      ].join("\n")
      return added.length === 0 && off.length > 0 ? fail(text) : ok(text)
    }).pipe(
      Effect.catch((reason) =>
        Effect.succeed(fail(`No comment was left: Humanity could not read the changes. ${reason}`)),
      ),
    )

  const resolve = (args: unknown) =>
    Effect.gen(function* () {
      const ids = Option.getOrUndefined(decodeIds(args))?.ids ?? []
      const there = yield* source.list
      const gone = there.filter((each) => ids.includes(each.id))
      yield* source.remove(gone.map((each) => each.id))
      const left = there.filter((each) => !ids.includes(each.id))
      return ok(
        [
          ...(gone.length === 0 ? [] : [`Resolved ${plural(gone.length, "comment")}.`]),
          ...(left.length === 0
            ? ["None of your comments is left on the changes."]
            : [`Still on the changes:`, ...listing(left)]),
        ].join("\n"),
      )
    })

  return (tool: ReviewToolName, args: unknown): Effect.Effect<ToolText> =>
    tool === "comment_on_changes" ? comment(args) : resolve(args)
}
