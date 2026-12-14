import type { ProposedChange } from "@humanity/contracts"
import { memo, useEffect } from "react"
import { ChangeCard } from "./ChangeCard.tsx"
import { useDecisionShortcuts } from "./decisionShortcuts.ts"

export const ChangeCards = memo(function ChangeCards({
  changes,
  file,
  shortcuts = true,
}: {
  readonly shortcuts?: boolean
  readonly changes: ReadonlyArray<ProposedChange>
  readonly file: string | undefined
}) {
  const current = changes.find((change) => change.filePath === file) ?? changes[0]
  const currentId = current?.id

  useEffect(() => {
    if (currentId === undefined) return
    document
      .querySelector(`[data-change-id="${currentId}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [currentId])

  useDecisionShortcuts(
    shortcuts && currentId !== undefined ? `[data-change-id="${currentId}"]` : undefined,
  )

  return changes.map((change) => (
    <div key={change.id} className="rounded-lg bg-background">
      <ChangeCard change={change} />
    </div>
  ))
})
