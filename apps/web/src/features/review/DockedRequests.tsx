import {
  effectiveSettingsOf,
  type PendingConfirmation,
  type Project,
  type ProposedChange,
  sensitivePathNamed,
  setupCall,
} from "@humanity/contracts"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { type ReactNode, useState } from "react"
import { Hint } from "@/components/Hint"
import { Button } from "@/components/ui/button"
import { ChangeCard } from "./ChangeCard.tsx"
import { ConfirmationCard } from "./ConfirmationCard.tsx"
import { SecretPanel } from "./SecretPanel.tsx"
import { useDecisionShortcuts } from "./decisionShortcuts.ts"

type Request =
  | { readonly _tag: "confirmation"; readonly confirmation: PendingConfirmation }
  | { readonly _tag: "change"; readonly change: ProposedChange }

const idOf = (request: Request): string =>
  request._tag === "change" ? request.change.id : request.confirmation.id

interface Selection {
  readonly id: string | undefined
  readonly index: number
}

export function DockedRequests({
  confirmations,
  changes,
  project,
  worktreePath,
  file,
  shelf,
}: {
  readonly confirmations: ReadonlyArray<PendingConfirmation>
  readonly changes: ReadonlyArray<ProposedChange>
  readonly project: Project
  readonly worktreePath: string
  readonly file: string | undefined
  readonly shelf?: ReactNode
}) {
  const requests: ReadonlyArray<Request> = [
    ...confirmations.map((confirmation) => ({ _tag: "confirmation" as const, confirmation })),
    ...changes.map((change) => ({ _tag: "change" as const, change })),
  ]
  const fileIndex = requests.findIndex(
    (request) => request._tag === "change" && request.change.filePath === file,
  )
  const [selection, setSelection] = useState<Selection>({
    id: undefined,
    index: Math.max(0, fileIndex),
  })
  const [seenFile, setSeenFile] = useState(file)
  if (file !== seenFile) {
    setSeenFile(file)
    const match = requests[fileIndex]
    if (match !== undefined) setSelection({ id: idOf(match), index: fileIndex })
  }

  const found = requests.findIndex((request) => idOf(request) === selection.id)
  const at = found >= 0 ? found : Math.min(selection.index, requests.length - 1)
  const current = requests[at]
  const select = (index: number) => {
    const target = requests[index]
    if (target !== undefined) setSelection({ id: idOf(target), index })
  }

  useDecisionShortcuts(
    current?._tag === "change" ? `[data-change-id="${current.change.id}"]` : undefined,
  )

  if (current === undefined) return null

  const pager =
    requests.length > 1 ? (
      <span className="-my-0.5 -mr-1 flex items-center gap-0.5 text-xs text-muted-foreground">
        <Hint label="Previous request">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Previous request"
            disabled={at === 0}
            onClick={() => select(at - 1)}
          >
            <ChevronLeft />
          </Button>
        </Hint>
        <span className="tabular-nums">
          {at + 1} of {requests.length}
        </span>
        <Hint label="Next request">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Next request"
            disabled={at === requests.length - 1}
            onClick={() => select(at + 1)}
          >
            <ChevronRight />
          </Button>
        </Hint>
      </span>
    ) : undefined

  if (current._tag === "change") {
    return (
      <ChangeCard key={current.change.id} change={current.change} pager={pager} shelf={shelf} />
    )
  }
  const { confirmation } = current
  const setup = setupCall(confirmation.toolName, confirmation.input)
  if (setup?.tool === "request_secret") {
    return (
      <SecretPanel
        key={confirmation.id}
        confirmation={confirmation}
        call={setup}
        pager={pager}
        shelf={shelf}
      />
    )
  }
  return (
    <ConfirmationCard
      key={confirmation.id}
      confirmation={confirmation}
      shortcuts
      projectId={project.id}
      pager={pager}
      shelf={shelf}
      sensitivePath={sensitivePathNamed(
        effectiveSettingsOf(project).sensitivePaths,
        confirmation.toolName,
        confirmation.input,
        worktreePath,
      )}
    />
  )
}
