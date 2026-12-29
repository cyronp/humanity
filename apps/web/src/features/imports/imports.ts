import { type ImportCandidate, PROVIDER_NAMES } from "@humanity/contracts"

export const matchesCandidate = (candidate: ImportCandidate, query: string): boolean => {
  const text = [candidate.title, candidate.accountName, PROVIDER_NAMES[candidate.provider]]
    .join(" ")
    .toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

export const resumeLabel = (candidate: Pick<ImportCandidate, "imported" | "resume">): string =>
  candidate.imported !== null
    ? "Open the thread"
    : candidate.resume === "native"
      ? "Can go on"
      : "As a record"
