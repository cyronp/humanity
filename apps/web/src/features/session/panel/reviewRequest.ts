import type { DiffScope } from "@humanity/contracts"

const asked = (what: string) =>
  `Review ${what}. Leave a comment on each line that needs work, then tell me what you think overall.`

export const REVIEW_CHANGES = asked("this thread's changes")

export const reviewRequest = (
  scope: DiffScope,
  lastTurn: string | undefined,
): string | undefined => {
  if (scope === "uncommitted") return asked("the uncommitted changes")
  if (scope === "branch") return asked("this branch's changes")
  return scope.turn === lastTurn ? asked("what the last turn changed") : undefined
}
