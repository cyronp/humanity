import {
  type AgentProvider,
  AgentSetup,
  AgentSetupInvalid,
  envNameProblem,
  launchOptionsProblem,
  NO_AGENT_SETUP,
} from "@humanity/contracts"
import { Context, Effect, FileSystem, Layer, Option, Schema, Semaphore } from "effect"
import { applyAgentSetups, setupKey } from "../agent/agentSetup.ts"
import { ServerConfig } from "../ServerConfig.ts"
import { decode } from "../unknown.ts"

const decodeSetups = decode(Schema.fromJsonString(Schema.Record(Schema.String, AgentSetup)))

const invalid = (reason: string) => new AgentSetupInvalid({ reason })

/** What the human set up for each agent: variables, launch options and models, in an owner-only file. */
export class AgentSetups extends Context.Service<
  AgentSetups,
  {
    readonly get: (provider: AgentProvider, agentId: string | null) => Effect.Effect<AgentSetup>
    readonly set: (
      provider: AgentProvider,
      agentId: string | null,
      setup: AgentSetup,
    ) => Effect.Effect<AgentSetup, AgentSetupInvalid>
  }
>()("humanity/AgentSetups") {
  static readonly layer = Layer.effect(
    AgentSetups,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const path = (yield* ServerConfig).agentSetupsPath
      const lock = Semaphore.makeUnsafe(1)
      let setups: Readonly<Record<string, AgentSetup>> = yield* fs.readFileString(path).pipe(
        Effect.map((text) => Option.getOrElse(decodeSetups(text), () => ({}))),
        Effect.orElseSucceed(() => ({})),
      )
      applyAgentSetups(setups)

      const save = (next: Readonly<Record<string, AgentSetup>>) =>
        fs.writeFileString(`${path}.new`, JSON.stringify(next, null, 2), { mode: 0o600 }).pipe(
          Effect.andThen(fs.rename(`${path}.new`, path)),
          Effect.andThen(
            Effect.sync(() => {
              setups = next
              applyAgentSetups(next)
            }),
          ),
          Effect.mapError(() => invalid("It could not be saved.")),
        )

      return {
        get: (provider, agentId) =>
          Effect.sync(() => setups[setupKey(provider, agentId)] ?? NO_AGENT_SETUP),
        set: (provider, agentId, setup) =>
          lock.withPermits(1)(
            Effect.gen(function* () {
              const variables = setup.variables.map((each) => ({
                ...each,
                name: each.name.trim(),
              }))
              const names = new Set<string>()
              for (const { name } of variables) {
                const problem = envNameProblem(name)
                if (problem !== undefined) return yield* invalid(problem)
                if (names.has(name)) return yield* invalid(`${name} is set twice.`)
                names.add(name)
              }
              const options = setup.options.trim()
              const problem = launchOptionsProblem(provider, options)
              if (problem !== undefined) return yield* invalid(problem)
              const ids = setup.models.map((model) => model.value)
              const twice = ids.find((id, index) => ids.indexOf(id) !== index)
              if (twice !== undefined) return yield* invalid(`${twice} is there twice.`)
              const next: AgentSetup = { ...setup, variables, options }
              const key = setupKey(provider, agentId)
              const { [key]: _, ...others } = setups
              const empty =
                variables.length === 0 &&
                options === "" &&
                setup.models.length === 0 &&
                setup.backupModel === null
              yield* save(empty ? others : { ...others, [key]: next })
              return next
            }),
          ),
      }
    }),
  )
}
