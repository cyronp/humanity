// Temporary: two looks for a thread that leads others. Removed once one is picked.
import { useAtomValue } from "@effect/atom-react"
import type { Approval, Project, Session } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { ChevronLeft, ChevronRight, CircleCheck, GitPullRequest, PanelRight } from "lucide-react"
import { type ReactNode, useState } from "react"
import { IconButton } from "@/components/IconButton"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { ShelfRow } from "@/features/chat/ComposerShelf"
import { useOpenBeside } from "@/features/panes/openBeside"
import { ProviderIcon } from "@/features/providers/ProviderIcon"
import { ConfirmationCard } from "@/features/review/ConfirmationCard"
import { QuestionPanel } from "@/features/questions/QuestionPanel"
import { allSessionsAtom } from "@/features/session/atoms"
import { NowIcon } from "@/features/sidebar/NowIcon"
import { NOW } from "@/features/sidebar/nowLook"
import type { ThreadNow } from "@/features/sidebar/threadNow"
import { threadNow } from "@/features/sidebar/threadNow"
import { approvalSession, useAllTelemetry, usePendingApprovals } from "@/features/telemetry/atoms"
import { parseQuestions, QUESTION_TOOL } from "@humanity/contracts"
import { TONE_TEXT } from "./statusTone.ts"

export const leadMock = (): "a" | "b" | undefined => {
  const stored = localStorage.getItem("humanity.mock.lead")
  return stored === "a" || stored === "b" ? stored : undefined
}

interface Member {
  readonly session: Session
  readonly line: ThreadNow | undefined
  readonly requests: ReadonlyArray<Approval>
}

const useTeam = (leadId: string): ReadonlyArray<Member> => {
  const result = useAtomValue(allSessionsAtom)
  const telemetry = useAllTelemetry()
  const approvals = usePendingApprovals()
  const all = AsyncResult.isSuccess(result) ? result.value : []
  return all
    .filter((each) => each.parentId === leadId && each.relation === "opened")
    .map((session) => {
      const requests = approvals.filter((each) => approvalSession(each) === session.id)
      return {
        session,
        requests,
        line: threadNow(session, telemetry.get(session.id), requests),
      }
    })
}

const split = (team: ReadonlyArray<Member>) => ({
  asking: team.filter((each) => each.requests.length > 0),
  review: team.filter((each) => each.line?.kind === "review"),
  working: team.filter((each) => each.line?.kind === "working"),
  later: team.filter((each) => each.line?.kind === "later"),
})

export const useLeadLine = (session: Session): ThreadNow | undefined => {
  const team = useTeam(session.id)
  if (leadMock() === undefined || team.length === 0) return undefined
  const { asking, review, working } = split(team)
  return {
    kind: "question",
    word: `${asking.length} ask`,
    detail: `${review.length} to review, ${working.length} working`,
    more: 0,
  }
}

function Request({
  member,
  project,
  shelf,
}: {
  readonly member: Member
  readonly project: Project
  readonly shelf?: ReactNode
}) {
  const [approval] = member.requests
  if (approval?._tag !== "confirmation") return null
  const { confirmation } = approval
  const questions =
    confirmation.toolName === QUESTION_TOOL ? parseQuestions(confirmation.input) : undefined
  return questions !== undefined ? (
    <QuestionPanel
      key={confirmation.id}
      confirmation={confirmation}
      questions={questions}
      shelf={shelf}
    />
  ) : (
    <ConfirmationCard
      key={confirmation.id}
      confirmation={confirmation}
      projectId={project.id}
      shelf={shelf}
    />
  )
}

/** Option A: the team's requests are answered above the lead's message box. */
export function LeadDock({
  session,
  project,
}: {
  readonly session: Session
  readonly project: Project
}) {
  const team = useTeam(session.id)
  const openBeside = useOpenBeside()
  const [at, setAt] = useState(0)
  const { asking, review, working, later } = split(team)
  const current = asking[Math.min(at, asking.length - 1)]
  if (team.length === 0) return null
  return (
    <div className="@container/composer flex flex-col gap-3">
      <div className="flex min-w-0 items-center gap-4 px-1 text-2sm text-muted-foreground">
        {working.map(({ session: each, line }) => (
          <button
            key={each.id}
            type="button"
            className="flex min-w-0 cursor-pointer items-center gap-1.5 hover:text-foreground"
            onClick={() => openBeside(each)}
          >
            {line !== undefined && <NowIcon line={line} />}
            <span className="truncate text-foreground">{each.title}</span>
            <span className="shrink-0 tabular-nums">{line?.word}</span>
          </button>
        ))}
        <span className="ml-auto flex shrink-0 items-center gap-4">
          <button
            type="button"
            className="flex cursor-pointer items-center gap-1.5 text-success hover:underline"
          >
            {review[0]?.line !== undefined && <NowIcon line={review[0].line} />}
            {review.length} to review
          </button>
          {later.length > 0 && <span>{later.length} not started</span>}
        </span>
      </div>
      {current !== undefined && (
        <Request
          member={current}
          project={project}
          shelf={
            <ShelfRow
              role="group"
              label="Who asks"
              urgency="doing"
              icon={<ProviderIcon provider={current.session.provider} className="size-3.5" />}
              title={current.session.title}
            >
              <Button
                type="button"
                variant="muted"
                size="xs"
                onClick={() => openBeside(current.session)}
              >
                Open
              </Button>
              {asking.length > 1 && (
                <>
                  <IconButton
                    variant="muted"
                    size="icon-xs"
                    label="Previous request"
                    disabled={at === 0}
                    onClick={() => setAt(at - 1)}
                  >
                    <ChevronLeft />
                  </IconButton>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {at + 1} of {asking.length}
                  </span>
                  <IconButton
                    variant="muted"
                    size="icon-xs"
                    label="Next request"
                    disabled={at >= asking.length - 1}
                    onClick={() => setAt(at + 1)}
                  >
                    <ChevronRight />
                  </IconButton>
                </>
              )}
            </ShelfRow>
          }
        />
      )}
    </div>
  )
}

function Lane({
  label,
  count,
  tone,
  children,
}: {
  readonly label: string
  readonly count: number
  readonly tone?: string
  readonly children: ReactNode
}) {
  if (count === 0) return null
  return (
    <section aria-label={label} className="flex flex-col gap-1.5">
      <h3 className={cn("px-1 text-xs font-medium text-muted-foreground", tone)}>
        {label} <span className="tabular-nums">{count}</span>
      </h3>
      {children}
    </section>
  )
}

function Row({
  member,
  detail,
  children,
}: {
  readonly member: Member
  readonly detail?: string | undefined
  readonly children?: ReactNode
}) {
  const openBeside = useOpenBeside()
  const { session, line } = member
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-foreground/5">
      {line !== undefined && (
        <span className={TONE_TEXT[NOW[line.kind].tone]}>
          <NowIcon line={line} />
        </span>
      )}
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer flex-col text-left"
        onClick={() => openBeside(session)}
      >
        <span className="truncate text-2sm font-medium">{session.title}</span>
        <span className="truncate text-xs text-muted-foreground tabular-nums">
          {detail ?? line?.detail}
        </span>
      </button>
      {children}
      <ProviderIcon provider={session.provider} className="size-3.5" />
    </div>
  )
}

/** Option B: the whole team beside the chat, each thread answered and reviewed from its lane. */
export function LeadBoard({
  session,
  project,
}: {
  readonly session: Session
  readonly project: Project
}) {
  const team = useTeam(session.id)
  const telemetry = useAllTelemetry()
  const { asking, review, working, later } = split(team)
  if (team.length === 0) return null
  return (
    <aside
      aria-label="Team"
      className="panel mt-12 flex w-[25.5rem] shrink-0 flex-col border-t border-l"
    >
      <div className="flex h-11 shrink-0 items-center gap-2 border-b pr-2 pl-4">
        <span className="text-sm font-medium">Team</span>
        <span className="text-2sm text-muted-foreground tabular-nums">{team.length}</span>
        <Button type="button" variant="muted" size="xs" className="ml-auto">
          Stop all
        </Button>
        <IconButton variant="muted" size="icon-xs" label="Hide the team">
          <PanelRight />
        </IconButton>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-5 p-3">
          <Lane label="Needs you" count={asking.length} tone="text-warning">
            {asking.map((member) => (
              <div key={member.session.id} className="@container/composer pb-1.5">
                <Request
                  member={member}
                  project={project}
                  shelf={
                    <ShelfRow
                      role="group"
                      label="Who asks"
                      urgency="doing"
                      icon={
                        <ProviderIcon provider={member.session.provider} className="size-3.5" />
                      }
                      title={member.session.title}
                    />
                  }
                />
              </div>
            ))}
          </Lane>
          <Lane label="To review" count={review.length}>
            {review.map((member) => {
              const pull = telemetry.get(member.session.id)?.pullRequest
              return (
                <Row
                  key={member.session.id}
                  member={member}
                  detail={`#${pull?.number ?? ""}, ${member.line?.detail ?? ""}`}
                >
                  <Button type="button" variant="outline" size="xs">
                    Review
                  </Button>
                </Row>
              )
            })}
          </Lane>
          <Lane label="Working" count={working.length}>
            {working.map((member) => (
              <Row
                key={member.session.id}
                member={member}
                detail={`${member.line?.word ?? ""}, ${member.line?.detail ?? ""}`}
              />
            ))}
          </Lane>
          <Lane label="Not started" count={later.length}>
            {later.map((member) => (
              <Row
                key={member.session.id}
                member={member}
                detail="After the table and the picker"
              />
            ))}
          </Lane>
        </div>
      </ScrollArea>
    </aside>
  )
}

/** One quiet line for threads that finished close together, in place of a message per thread. */
export function TeamFinished({ ids }: { readonly ids: ReadonlyArray<string> }) {
  const result = useAtomValue(allSessionsAtom)
  const telemetry = useAllTelemetry()
  const openBeside = useOpenBeside()
  const all = AsyncResult.isSuccess(result) ? result.value : []
  const done = ids.flatMap((id) => all.find((each) => each.id === id) ?? [])
  return (
    <div className="flex flex-col gap-1.5 py-1 text-2sm text-muted-foreground">
      <div className="flex items-center gap-3 text-xs">
        <span className="h-px flex-1 bg-border" />
        {done.length} threads finished
        <span className="h-px flex-1 bg-border" />
      </div>
      {done.map((each) => {
        const facts = telemetry.get(each.id)
        return (
          <button
            key={each.id}
            type="button"
            className="flex min-w-0 cursor-pointer items-center gap-2 text-left hover:text-foreground"
            onClick={() => openBeside(each)}
          >
            <CircleCheck className="size-3.5 shrink-0 text-success" />
            <span className="truncate text-foreground">{each.title}</span>
            <span className="flex shrink-0 items-center gap-1 tabular-nums">
              <GitPullRequest className="size-3" />
              {facts?.pullRequest?.number}
            </span>
            <span className="shrink-0 tabular-nums">
              +{facts?.toReview?.additions} −{facts?.toReview?.deletions}
            </span>
          </button>
        )
      })}
    </div>
  )
}
