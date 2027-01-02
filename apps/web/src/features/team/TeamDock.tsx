import { useAtomValue } from "@effect/atom-react"
import type { Approval, Session } from "@humanity/contracts"
import { AsyncResult } from "effect/reactivity"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { ShelfRow } from "@/features/chat/ComposerShelf"
import { useOpenBeside } from "@/features/panes/openBeside"
import { useShownThreads } from "@/features/panes/shownThreads"
import { threadProjectsAtom } from "@/features/projects/atoms"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { RequestView } from "@/features/review/RequestView"
import { approvalKey } from "@/features/telemetry/atoms"
import type { Member } from "./team.ts"
import { TeamLine } from "./TeamLine.tsx"
import { useTeam } from "./useTeam.ts"

/** What a lead's team does, and what it asks, above the lead's message box. */
export function TeamDock({
  session,
  answers,
}: {
  readonly session: Session
  /** False while the lead itself asks something. */
  readonly answers: boolean
}) {
  const team = useTeam(session.id)
  if (team.length === 0) return null
  return (
    <>
      <TeamLine session={session} team={team} />
      {answers && <TeamRequests team={team} />}
    </>
  )
}

interface Asked {
  readonly approval: Approval
  readonly session: Session
}

const keyOf = ({ approval }: Asked) => approvalKey(approval)

function TeamRequests({ team }: { readonly team: ReadonlyArray<Member> }) {
  const shown = useShownThreads()
  const openBeside = useOpenBeside()
  const projects = useAtomValue(threadProjectsAtom)
  const [selection, setSelection] = useState<{ readonly key?: string; readonly index: number }>({
    index: 0,
  })
  // A thread open beside this one asks in its own place.
  const asked = team
    .filter(({ session }) => !shown.includes(session.id))
    .flatMap(({ session, requests }) => requests.map((approval): Asked => ({ approval, session })))
  const found = asked.findIndex((each) => keyOf(each) === selection.key)
  const at = found >= 0 ? found : Math.min(selection.index, asked.length - 1)
  const current = asked[at]
  if (current === undefined) return null
  const select = (index: number) => {
    const next = asked[index]
    if (next !== undefined) setSelection({ key: keyOf(next), index })
  }
  const { session, approval } = current
  return (
    <div
      role="group"
      aria-label={`${session.title} asks`}
      className="@container/composer flex flex-col"
    >
      <RequestView
        key={keyOf(current)}
        approval={approval}
        session={session}
        project={
          AsyncResult.isSuccess(projects)
            ? projects.value.find((project) => project.id === session.projectId)
            : undefined
        }
        aside
        shelf={
          <ShelfRow
            role="group"
            label="Who asks"
            urgency="doing"
            icon={
              <ProviderIcon
                provider={session.provider}
                model={session.model}
                className="size-3.5"
              />
            }
            title={session.title}
          >
            <Button type="button" variant="muted" size="xs" onClick={() => openBeside(session)}>
              Open
            </Button>
            {asked.length > 1 && (
              <>
                <IconButton
                  type="button"
                  variant="muted"
                  size="icon-xs"
                  label="Previous request"
                  disabled={at === 0}
                  onClick={() => select(at - 1)}
                >
                  <ChevronLeft />
                </IconButton>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {at + 1} of {asked.length}
                </span>
                <IconButton
                  type="button"
                  variant="muted"
                  size="icon-xs"
                  label="Next request"
                  disabled={at === asked.length - 1}
                  onClick={() => select(at + 1)}
                >
                  <ChevronRight />
                </IconButton>
              </>
            )}
          </ShelfRow>
        }
      />
    </div>
  )
}
