import { groupBy } from "@humanity/contracts"
import { Context, Effect, Layer } from "effect"
import { SqlClient } from "effect/sql"

interface Kept {
  readonly project: string | null
  readonly statement: string
  readonly rationale: string
}

const oneLine = (text: string) => text.replaceAll(/\s+/g, " ").trim()

const toMarkdown = (kept: ReadonlyArray<Kept>): string => {
  const groups = groupBy(kept, (each) => each.project ?? "Every project")
  return [...groups]
    .map(([name, entries]) =>
      [
        `## ${oneLine(name)}`,
        "",
        ...entries.map(({ statement, rationale }) => {
          const why = oneLine(rationale)
          return `- ${oneLine(statement)}${why === "" ? "" : `\n  ${why}`}`
        }),
      ].join("\n"),
    )
    .join("\n\n")
    .concat("\n")
}

/** Hands back the rules and decisions that earlier versions kept in the database. */
export class MemoryService extends Context.Service<
  MemoryService,
  { readonly exportAll: Effect.Effect<string | null> }
>()("humanity/MemoryService") {
  static readonly layer = Layer.effect(
    MemoryService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient
      return {
        exportAll: Effect.gen(function* () {
          const rules = yield* sql<Kept>`
            SELECT projects.name AS project, statement, rationale
            FROM memories LEFT JOIN projects ON projects.id = memories.project_id
            WHERE memories.state = 'approved'
            ORDER BY memories.project_id IS NOT NULL, projects.name, pinned DESC, memories.created_at
          `
          // A decision that new threads were told is a rule already.
          const decisions = yield* sql<Kept>`
            SELECT projects.name AS project, title AS statement, rationale
            FROM architecture_decisions AS decisions
            JOIN projects ON projects.id = decisions.project_id
            WHERE decisions.superseded_by IS NULL AND NOT EXISTS (
              SELECT 1 FROM memories
              WHERE memories.id = decisions.memory_id AND memories.state = 'approved'
            )
            ORDER BY projects.name, decided_at
          `
          const kept = [...rules, ...decisions]
          return kept.length === 0 ? null : toMarkdown(kept)
        }).pipe(Effect.orDie),
      }
    }),
  )
}
