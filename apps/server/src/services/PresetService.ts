import {
  MAX_PRESETS,
  type Preset,
  type PresetDraft,
  PresetIcon,
  PresetInvalid,
  PresetNotFound,
  PresetSkill,
  secretsInLine,
} from "@humanity/contracts"
import { Context, DateTime, Effect, Layer, Schema } from "effect"
import { SqlClient, SqlSchema } from "effect/sql"
import { randomUUID } from "node:crypto"

const PresetRow = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  icon: PresetIcon,
  description: Schema.String,
  skills_json: Schema.fromJsonString(Schema.Array(PresetSkill)),
  servers_json: Schema.fromJsonString(Schema.Array(Schema.String)),
  instructions: Schema.String,
  updated_at: Schema.String,
})

const toPreset = (row: typeof PresetRow.Type): Preset => ({
  id: row.id,
  name: row.name,
  icon: row.icon,
  description: row.description,
  skills: row.skills_json,
  mcpServers: row.servers_json,
  instructions: row.instructions,
  updatedAt: row.updated_at,
})

const lastOfEach = (skills: PresetDraft["skills"]): PresetDraft["skills"] => [
  ...new Map(skills.map((skill) => [skill.name, skill])).values(),
]

export class PresetService extends Context.Service<
  PresetService,
  {
    readonly list: Effect.Effect<ReadonlyArray<Preset>>
    readonly get: (id: string) => Effect.Effect<Preset, PresetNotFound>
    /** Whether it can be saved, without saving it. */
    readonly check: (draft: PresetDraft) => Effect.Effect<void, PresetInvalid | PresetNotFound>
    readonly save: (draft: PresetDraft) => Effect.Effect<Preset, PresetInvalid | PresetNotFound>
    readonly remove: (id: string) => Effect.Effect<void>
  }
>()("humanity/PresetService") {
  static readonly layer = Layer.effect(
    PresetService,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient

      const findAll = SqlSchema.findAll({
        Request: Schema.Void,
        Result: PresetRow,
        execute: () => sql`SELECT * FROM presets ORDER BY name COLLATE NOCASE`,
      })
      const list = findAll(undefined).pipe(
        Effect.map((rows) => rows.map(toPreset)),
        Effect.orDie,
      )

      const get = (id: string) =>
        Effect.flatMap(list, (presets) => {
          const preset = presets.find((each) => each.id === id)
          return preset === undefined
            ? Effect.fail(new PresetNotFound({ presetId: id }))
            : Effect.succeed(preset)
        })

      const check = Effect.fn("PresetService.check")(function* (draft: PresetDraft) {
        const known = yield* list
        if (draft.id !== undefined && !known.some((each) => each.id === draft.id)) {
          return yield* new PresetNotFound({ presetId: draft.id })
        }
        if (draft.id === undefined && known.length >= MAX_PRESETS) {
          return yield* new PresetInvalid({ reason: `There are already ${MAX_PRESETS} presets.` })
        }
        const name = draft.name.trim()
        const taken = known.find((each) => each.name.toLowerCase() === name.toLowerCase())
        if (taken !== undefined && taken.id !== draft.id) {
          return yield* new PresetInvalid({
            reason: `A preset named "${taken.name}" already exists. Pick another name.`,
          })
        }
        const written = [name, draft.description, ...draft.instructions.split("\n")]
        if (written.some((line) => secretsInLine(line).length > 0)) {
          return yield* new PresetInvalid({
            reason: "That looks like it holds a key or token. Take it out of the preset.",
          })
        }
      })

      const save = Effect.fn("PresetService.save")(function* (draft: PresetDraft) {
        yield* check(draft)
        const preset: Preset = {
          id: draft.id ?? randomUUID(),
          name: draft.name.trim(),
          icon: draft.icon,
          description: draft.description.trim(),
          skills: lastOfEach(draft.skills),
          mcpServers: [...new Set(draft.mcpServers)],
          instructions: draft.instructions.trim(),
          updatedAt: DateTime.formatIso(yield* DateTime.now),
        }
        yield* sql`
          INSERT INTO presets ${sql.insert({
            id: preset.id,
            name: preset.name,
            icon: preset.icon,
            description: preset.description,
            skills_json: JSON.stringify(preset.skills),
            servers_json: JSON.stringify(preset.mcpServers),
            instructions: preset.instructions,
            updated_at: preset.updatedAt,
          })}
          ON CONFLICT (id) DO UPDATE SET name = excluded.name, icon = excluded.icon,
            description = excluded.description, skills_json = excluded.skills_json,
            servers_json = excluded.servers_json, instructions = excluded.instructions,
            updated_at = excluded.updated_at
        `.pipe(Effect.orDie)
        return preset
      })

      return PresetService.of({
        list,
        get,
        check,
        save,
        remove: (id) => sql`DELETE FROM presets WHERE id = ${id}`.pipe(Effect.orDie, Effect.asVoid),
      })
    }),
  )
}
