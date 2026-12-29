import { type Capture, groupBy } from "@humanity/contracts"

export interface CapturePair {
  readonly id: string
  readonly label: string
  readonly before: Capture | undefined
  readonly after: Capture | undefined
}

/** The newest picture of each side counts, and the newest pair comes first. */
export const pairsOf = (captures: ReadonlyArray<Capture>): ReadonlyArray<CapturePair> => {
  const sorted = captures
    .filter((capture) => capture.role !== "step")
    .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
  return [...groupBy(sorted, (capture) => capture.pairId)]
    .map(([id, own]) => ({
      id,
      label: own[0]?.label ?? "",
      before: own.findLast((capture) => capture.role === "before"),
      after: own.findLast((capture) => capture.role === "after"),
      at: own.at(-1)?.createdAt ?? "",
    }))
    .toSorted((a, b) => b.at.localeCompare(a.at))
    .map(({ id, label, before, after }) => ({ id, label, before, after }))
}

export const changedShare = (changed: number, compared: number): string => {
  if (compared === 0) return "Everything is masked."
  if (changed === 0) return "No difference outside the masks."
  const share = (changed / compared) * 100
  return `${share < 0.1 ? "Less than 0.1" : share.toFixed(1)}% of the picture changed.`
}

export const errorsIn = (capture: Pick<Capture, "consoleErrors" | "networkErrors">): string => {
  const kinds = [
    ...(capture.consoleErrors > 0 ? [`${capture.consoleErrors} in the console`] : []),
    ...(capture.networkErrors > 0 ? [`${capture.networkErrors} on the network`] : []),
  ]
  return kinds.length === 0 ? "no errors" : `errors: ${kinds.join(", ")}`
}
