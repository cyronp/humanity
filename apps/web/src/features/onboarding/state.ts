import { useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { registry } from "@/lib/registry"
import { readStored, writeStored } from "@/lib/storage"

const STORAGE_KEY = "humanity.onboarding.completed"

const DEBUG_PARAM = "onboarding"

export const ONBOARDING_STEPS = ["agents", "workflow", "projects"] as const
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number]

export const parseStep = (value: unknown): OnboardingStep | undefined =>
  ONBOARDING_STEPS.find((step) => step === value)

export const hasCompletedOnboarding = (): boolean => readStored(STORAGE_KEY) !== null

export const completeOnboarding = (): void => writeStored(STORAGE_KEY, new Date().toISOString())

interface OnboardingState {
  readonly open: boolean
  readonly step: OnboardingStep
}

const debugParam = (): string | null => {
  try {
    return new URLSearchParams(window.location.search).get(DEBUG_PARAM)
  } catch {
    return null
  }
}

const initialState = (): OnboardingState => {
  const debug = debugParam()
  if (debug === "reset") writeStored(STORAGE_KEY, null)
  if (debug !== null) return { open: true, step: parseStep(debug) ?? "agents" }
  return { open: !hasCompletedOnboarding(), step: "agents" }
}

const stateAtom = Atom.make(initialState()).pipe(Atom.keepAlive)

export const openOnboarding = (step: OnboardingStep = "agents"): void =>
  registry.set(stateAtom, { open: true, step })

export const closeOnboarding = (): void => {
  completeOnboarding()
  registry.update(stateAtom, (state) => ({ ...state, open: false }))
}

export const useOnboarding = (): OnboardingState => useAtomValue(stateAtom)
