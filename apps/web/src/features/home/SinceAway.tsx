import { useAtomValue } from "@effect/atom-react"
import type { BriefingEntry, BriefingKind } from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import {
  CircleAlert,
  CircleCheck,
  GitPullRequest,
  ListChecks,
  type LucideIcon,
  MessageCircleQuestion,
} from "lucide-react"
import { useEffect, useState } from "react"
import { InlineError } from "@/components/InlineError"
import { Button } from "@/components/ui/button"
import { threadProjectsAtom } from "@/features/projects/atoms"
import { allSessionsAtom } from "@/features/session/atoms"
import { registry } from "@/lib/registry"
import { HumanityClient, keys } from "@/lib/rpc"
import { useAction } from "@/lib/useAction"
import { whenOf } from "@/lib/when"
import { groupByProject, sessionPulse } from "./awayGroups.ts"
import { cn } from "cn"
import { Reveal } from "@/components/motion/Reveal"

export const briefingAtom = HumanityClient.query("Briefing.get", undefined, {
  reactivityKeys: [keys.briefing],
})
const acknowledgeAtom = HumanityClient.mutation("Briefing.acknowledge")

const KIND: Readonly<Record<BriefingKind, { readonly icon: LucideIcon; readonly name: string }>> = {
  waiting: { icon: MessageCircleQuestion, name: "Waiting for you" },
  failed: { icon: CircleAlert, name: "Failed" },
  checks: { icon: ListChecks, name: "Checks" },
  pull_request: { icon: GitPullRequest, name: "Pull request" },
  completed: { icon: CircleCheck, name: "Finished" },
}

const SHOWN = 8

/** Reads the briefing again whenever a thread starts, stops or waits. */
export const useFreshBriefing = (): void => {
  const sessions = useAtomValue(allSessionsAtom)
  const pulse = AsyncResult.isSuccess(sessions) ? sessionPulse(sessions.value) : ""
  useEffect(() => {
    if (pulse !== "") registry.refresh(briefingAtom)
  }, [pulse])
}

/** Puts away what can be read. A request stays until it is answered. */
export function AcknowledgeButton({
  entries,
  className,
}: {
  readonly entries: ReadonlyArray<BriefingEntry>
  readonly className?: string
}) {
  const acknowledge = useAction(acknowledgeAtom)
  const newest = entries
    .filter((entry) => !entry.unresolved)
    .map((entry) => entry.at)
    .toSorted()
    .at(-1)
  if (newest === undefined) return null
  return (
    <>
      {acknowledge.error !== undefined && <InlineError>{acknowledge.error}</InlineError>}
      <Button
        variant="muted"
        size="xs"
        className={className}
        disabled={acknowledge.pending}
        onClick={() =>
          void acknowledge.run({ payload: { at: newest }, reactivityKeys: [keys.briefing] })
        }
      >
        Mark as read
      </Button>
    </>
  )
}

export function SinceAway() {
  useFreshBriefing()
  const result = useAtomValue(briefingAtom)
  const projects = useAtomValue(threadProjectsAtom)
  const [all, setAll] = useState(false)

  const entries = AsyncResult.isSuccess(result) ? result.value.entries : []
  const list = AsyncResult.isSuccess(projects) ? projects.value : []
  const groups = groupByProject(all ? entries : entries.slice(0, SHOWN))
  return (
    <Reveal
      open={entries.length > 0}
      role="region"
      aria-labelledby="since-away"
      className="mt-6 flex w-full max-w-184 flex-col gap-3 px-1 text-left"
    >
      <div className="flex min-h-7 items-center gap-2">
        <h2 id="since-away" className="flex-1 text-2sm font-medium">
          Since you were away
        </h2>
        <AcknowledgeButton entries={entries} className="-mr-2" />
      </div>
      {groups.map(({ projectId, entries: own }) => (
        <div key={projectId}>
          <h3 className="text-xs text-muted-foreground">
            {list.find((project) => project.id === projectId)?.name ?? "Removed project"}
          </h3>
          <ul>
            {own.map((entry) => (
              <BriefingRow key={entry.id} entry={entry} grows={entries.indexOf(entry) >= SHOWN} />
            ))}
          </ul>
        </div>
      ))}
      {!all && entries.length > SHOWN && (
        <Button variant="muted" size="xs" className="-ml-2 self-start" onClick={() => setAll(true)}>
          Show {entries.length - SHOWN} more
        </Button>
      )}
    </Reveal>
  )
}

export function BriefingRow({
  entry,
  grows = false,
  onOpened,
}: {
  readonly entry: BriefingEntry
  readonly grows?: boolean
  readonly onOpened?: () => void
}) {
  const navigate = useNavigate()
  const { icon: Icon, name } = KIND[entry.kind]
  const { projectId, sessionId, messageId } = entry
  const tone =
    entry.kind === "failed"
      ? "text-destructive"
      : entry.unresolved
        ? "text-warning"
        : "text-muted-foreground"
  return (
    <li
      className={cn(
        grows &&
          "h-auto overflow-clip transition-[height,opacity] duration-200 ease-out [interpolate-size:allow-keywords] [overflow-clip-margin:0.5rem] starting:h-0 starting:opacity-0",
      )}
    >
      <button
        type="button"
        onClick={() => {
          onOpened?.()
          void navigate({
            to: "/projects/$projectId/sessions/$sessionId",
            params: { projectId, sessionId },
            ...(messageId === null ? {} : { search: { message: messageId } }),
          })
        }}
        className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-2sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon role="img" aria-label={name} className={`size-3.5 shrink-0 ${tone}`} />
        <span className="min-w-0 flex-1 truncate">
          {entry.threadTitle}
          <span className="text-muted-foreground"> · {entry.text}</span>
        </span>
        <time dateTime={entry.at} className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {whenOf(entry.at, new Date())}
        </time>
      </button>
    </li>
  )
}
