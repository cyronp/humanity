import { useAtomValue } from "@effect/atom-react"
import {
  isNoProject,
  type ModelDefault,
  type ProjectId,
  type PromptTemplate,
} from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { projectsAtom } from "@/features/projects/atoms"
import { DEFAULT_MODEL, modelDisplayName, modelKey } from "@/features/providers/models"
import { PROVIDER_IDS } from "@/features/providers/ProviderIcon"
import { useProviderModels } from "@/features/providers/useProviderModels"

export const EVERY = "every"
export const ANY_MODEL = "any"

interface Option {
  readonly value: string
  readonly label: string
}

const EVERY_OPTION: Option = { value: EVERY, label: "every project" }

/** The projects a template can be offered in, and all of them at once. */
export const useProjectScopes = (): ReadonlyArray<Option> => {
  const projects = useAtomValue(projectsAtom)
  const own = AsyncResult.isSuccess(projects) ? projects.value : []
  return [...own.map(({ id, name }) => ({ value: id as string, label: name })), EVERY_OPTION]
}

/** The same, for a template saved from a message of one project. */
export const useTemplateScopes = (projectId: ProjectId): ReadonlyArray<Option> => {
  const all = useProjectScopes()
  if (isNoProject(projectId)) return [EVERY_OPTION]
  const own = all.find((each) => each.value === projectId)
  return [own ?? { value: projectId, label: "this project" }, EVERY_OPTION]
}

/** The models a template can ask for, with the one it has even if it is gone. */
export const useTemplateModels = (template: PromptTemplate | undefined) => {
  const { models, connected } = useProviderModels()
  const offered = PROVIDER_IDS.filter((provider) => connected[provider]).flatMap(
    (provider) => models[provider],
  )
  const wanted = template?.model ?? null
  const own = wanted === null ? ANY_MODEL : keyOf(wanted)
  const options: ReadonlyArray<Option> = [
    { value: ANY_MODEL, label: "any model" },
    ...offered.map((each) => ({ value: modelKey(each), label: each.displayName })),
  ]
  const known = options.some((option) => option.value === own)
  return {
    own,
    options: known
      ? options
      : [...options, { value: own, label: `${wanted?.model ?? "its model"} (unavailable)` }],
    read: (key: string): ModelDefault | null => {
      if (key === ANY_MODEL) return null
      const picked = offered.find((each) => modelKey(each) === key)
      if (picked === undefined) return wanted
      return {
        provider: picked.provider,
        model: picked.value === DEFAULT_MODEL ? null : picked.value,
      }
    },
  }
}

const keyOf = ({ provider, model }: ModelDefault): string =>
  modelKey({ provider, value: model ?? DEFAULT_MODEL })

/** Whether the model a template asks for can be used here, and what it is called. */
export const useWantedModel = () => {
  const { models, connected, answered } = useProviderModels()
  return (wanted: ModelDefault) => ({
    name: modelDisplayName(models[wanted.provider], wanted.model),
    answered: answered[wanted.provider],
    available:
      connected[wanted.provider] &&
      models[wanted.provider].some((model) => model.value === (wanted.model ?? DEFAULT_MODEL)),
  })
}

export const sameModel = (a: ModelDefault, b: ModelDefault): boolean =>
  a.provider === b.provider && (a.model ?? DEFAULT_MODEL) === (b.model ?? DEFAULT_MODEL)
