import { useAtomValue } from "@effect/atom-react"
import { goalGoesOn, plural, RESUME_MESSAGE, type Session } from "@humanity/contracts"
import { cn } from "cn"
import { AsyncResult } from "effect/reactivity"
import { ChevronDown } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import { useOpenBeside } from "@/features/panes/openBeside"
import {
  allSessionsAtom,
  goalAtom,
  interruptAtom,
  sendMessageAtom,
  sendQueuedNowAtom,
  sessionStableViewAtom,
} from "@/features/session/atoms"
import { isBusy, threadNames } from "@/features/session/state"
import { TONE_TEXT } from "@/features/session/statusTone"
import { ThreadStatus } from "@/features/session/ThreadStatus"
import { NowIcon, spokenBefore } from "@/features/sidebar/NowIcon"
import { NOW } from "@/features/sidebar/nowLook"
import { useAction } from "@/lib/useAction"
import { type Member, teamFacts } from "./team.ts"

const SHOWN = 2

const LINK =
  "cursor-pointer rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"

/** One live line: who works, and what waits in the rest of the team. */
export function TeamLine({
  session,
  team,
}: {
  readonly session: Session
  readonly team: ReadonlyArray<Member>
}) {
  const openBeside = useOpenBeside()
  const [open, setOpen] = useState(false)
  const working = team.filter(({ state }) => state === "working")
  const shown = working.slice(0, SHOWN)
  const facts = [
    ...(working.length > SHOWN ? [`${working.length - SHOWN} more working`] : []),
    ...teamFacts(team, ["failed", "review", "later", "stopped"]).map(({ text }) => text),
  ]
  if (team.every(({ state }) => state === "done")) return null
  return (
    <div
      role="group"
      aria-label="Team"
      className="flex min-w-0 items-center gap-4 px-1 text-2sm text-muted-foreground"
    >
      {shown.map(({ session: each, line }) => (
        <button
          key={each.id}
          type="button"
          className={cn("flex min-w-0 items-center gap-1.5", LINK)}
          onClick={() => openBeside(each)}
        >
          {line !== undefined && <NowIcon line={line} />}
          <span className="truncate text-foreground">{each.title}</span>
          {line?.progress !== undefined && (
            <span className="shrink-0 tabular-nums">
              <span className="sr-only">{spokenBefore(line)}</span>
              {line.word}
            </span>
          )}
        </button>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn("ml-auto flex shrink-0 items-center gap-1 tabular-nums", LINK)}
          >
            {facts.length === 0 ? plural(team.length, "thread") : facts.join(" · ")}
            <ChevronDown aria-hidden className="size-3.5" />
          </button>
        </PopoverTrigger>
        <PopoverContent side="top" align="end" className="w-96 max-w-[calc(100vw-2rem)] gap-0 p-0">
          <TeamList session={session} team={team} onOpened={() => setOpen(false)} />
        </PopoverContent>
      </Popover>
    </div>
  )
}

function TeamList({
  session,
  team,
  onOpened,
}: {
  readonly session: Session
  readonly team: ReadonlyArray<Member>
  readonly onOpened: () => void
}) {
  const sessions = useAtomValue(allSessionsAtom)
  const view = useAtomValue(sessionStableViewAtom(session.id))
  const openBeside = useOpenBeside()
  const interrupt = useAction(interruptAtom)
  const resume = useAction(sendMessageAtom)
  const startNow = useAction(sendQueuedNowAtom)
  const goals = useAction(goalAtom)
  const all = AsyncResult.isSuccess(sessions) ? sessions.value : []
  const active = team.filter((member) => isBusy(member.session.status))
  const error = interrupt.error ?? resume.error ?? startNow.error ?? goals.error
  const stopAll = async () => {
    if (AsyncResult.isSuccess(view) && goalGoesOn(view.value?.goal?.status))
      await goals.run({ payload: { sessionId: session.id, command: { _tag: "pause" } } })
    if (isBusy(session.status)) await interrupt.run({ payload: { sessionId: session.id } })
    for (const member of active) await interrupt.run({ payload: { sessionId: member.session.id } })
  }
  const actionOf = ({ session: each }: Member) =>
    isBusy(each.status) ? (
      <Button
        type="button"
        size="xs"
        variant="ghost"
        onClick={() => void interrupt.run({ payload: { sessionId: each.id } })}
      >
        Stop
      </Button>
    ) : each.startsAfter !== undefined ? (
      <Button
        type="button"
        size="xs"
        variant="ghost"
        disabled={startNow.pending}
        onClick={() =>
          void startNow.run({
            payload: { sessionId: each.id, queuedId: each.startsAfter!.queuedId },
          })
        }
      >
        Start now
      </Button>
    ) : each.status === "interrupted" || each.status === "error" ? (
      <Button
        type="button"
        size="xs"
        variant="ghost"
        disabled={resume.pending}
        onClick={() => void resume.run({ payload: { sessionId: each.id, text: RESUME_MESSAGE } })}
      >
        Resume
      </Button>
    ) : null
  const detailOf = ({ session: each, line }: Member) =>
    each.startsAfter !== undefined
      ? `After ${threadNames(each.startsAfter.threads, all)}`
      : line === undefined
        ? undefined
        : [line.word, line.detail].filter((part) => part !== "").join(", ")
  return (
    <>
      <ScrollArea viewportClassName="max-h-80">
        <ul className="flex flex-col p-1.5">
          {team.map((member) => {
            const detail = detailOf(member)
            return (
              <li
                key={member.session.id}
                className="flex min-w-0 items-center gap-2.5 rounded-md px-2 py-1 hover:bg-foreground/5"
              >
                {member.line === undefined ? (
                  <ThreadStatus status={member.session.status} iconOnly />
                ) : (
                  <span className={TONE_TEXT[NOW[member.line.kind].tone]}>
                    <NowIcon line={member.line} />
                  </span>
                )}
                <button
                  type="button"
                  className="flex min-w-0 flex-1 cursor-pointer flex-col rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  onClick={() => {
                    onOpened()
                    openBeside(member.session)
                  }}
                >
                  <span className="max-w-full truncate text-2sm font-medium">
                    {member.session.title}
                  </span>
                  {detail !== undefined && (
                    <span className="max-w-full truncate text-xs text-muted-foreground tabular-nums">
                      {detail}
                    </span>
                  )}
                </button>
                {actionOf(member)}
              </li>
            )
          })}
        </ul>
      </ScrollArea>
      {error !== undefined && (
        <p role="alert" className="px-3.5 pb-2 text-2sm text-destructive">
          {error}
        </p>
      )}
      {active.length > 0 && (
        <div className="flex justify-end border-t p-1.5">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={interrupt.pending}
            onClick={() => void stopAll()}
          >
            Stop all
          </Button>
        </div>
      )}
    </>
  )
}
