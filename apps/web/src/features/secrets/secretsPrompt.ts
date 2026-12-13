import { useAtomValue } from "@effect/atom-react"
import type { SecretFinding } from "@humanity/contracts"
import { Cause, Exit, Predicate } from "effect"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"

export interface SecretsPrompt {
  readonly action: "commit" | "push"
  readonly findings: ReadonlyArray<SecretFinding>
  readonly resolve: (proceed: boolean) => void
}

const promptAtom = Atom.make<SecretsPrompt | undefined>(undefined).pipe(Atom.keepAlive)

export const useSecretsPrompt = (): SecretsPrompt | undefined => useAtomValue(promptAtom)

export const answerSecretsPrompt = (proceed: boolean): void => {
  const prompt = registry.get(promptAtom)
  registry.set(promptAtom, undefined)
  prompt?.resolve(proceed)
}

const askAboutSecrets = (
  action: SecretsPrompt["action"],
  findings: ReadonlyArray<SecretFinding>,
): Promise<boolean> =>
  new Promise((resolve) => {
    registry.get(promptAtom)?.resolve(false)
    registry.set(promptAtom, { action, findings, resolve })
  })

export const secretsFoundIn = (
  exit: Exit.Exit<unknown, unknown>,
):
  | { readonly action: SecretsPrompt["action"]; readonly findings: ReadonlyArray<SecretFinding> }
  | undefined => {
  if (Exit.isSuccess(exit)) return undefined
  const error: unknown = Cause.squash(exit.cause)
  if (!Predicate.isTagged(error, "SecretsFound")) return undefined
  const found = error as unknown as {
    readonly action: SecretsPrompt["action"]
    readonly findings: ReadonlyArray<SecretFinding>
  }
  return { action: found.action, findings: found.findings }
}

export const withSecretsCheck = async <A, E>(
  attempt: (allowSecrets: boolean) => Promise<Exit.Exit<A, E>>,
): Promise<Exit.Exit<A, E>> => {
  const first = await attempt(false)
  const found = secretsFoundIn(first)
  if (found === undefined) return first
  const proceed = await askAboutSecrets(found.action, found.findings)
  return proceed ? attempt(true) : first
}
