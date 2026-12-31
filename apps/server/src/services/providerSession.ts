import type { AgentCapabilities, AgentProvider } from "@humanity/contracts"
import type { AgentRun } from "../agent/AgentRunner.ts"
import { PROVIDER_TRAITS } from "../agent/providerTraits.ts"

export const capabilitiesOf = (
  provider: AgentProvider,
  run: Pick<AgentRun, "steering" | "steer" | "stopTask">,
): AgentCapabilities => ({
  steering: run.steer ? (run.steering ?? "native") : "none",
  stopTask: run.stopTask !== undefined,
  pdf: !PROVIDER_TRAITS[provider].refusesPdfs,
  nativeFork: PROVIDER_TRAITS[provider].forksOwnThread,
  reportsCost: PROVIDER_TRAITS[provider].reportsCost,
})
