import { useAtomValue } from "@effect/atom-react"
import { formatSpan, type TimeSpent, type UsageReport } from "@humanity/contracts"
import { useNavigate } from "@tanstack/react-router"
import { AsyncResult } from "effect/reactivity"
import { useMemo } from "react"
import { allSessionsAtom } from "@/features/session/atoms"
import { closeUsage } from "./usage.ts"

const TIME_PARTS = [
  {
    id: "workingMs",
    label: "Agent working",
    color: "var(--foreground)",
  },
  {
    id: "waitingMs",
    label: "Waiting on you",
    color: "var(--warning)",
  },
  {
    id: "idleMs",
    label: "Idle",
    color: "color-mix(in oklab, var(--foreground) 22%, var(--background))",
  },
] as const

const THREADS_SHOWN = 5

const totalOf = (time: TimeSpent) => time.workingMs + time.waitingMs + time.idleMs

function TimeBar({ time, scale }: { readonly time: TimeSpent; readonly scale: number }) {
  return (
    <div className="flex h-2 overflow-hidden rounded-full bg-muted">
      {TIME_PARTS.map((part) =>
        time[part.id] <= 0 ? null : (
          <div
            key={part.id}
            className="h-full"
            title={`${part.label}: ${formatSpan(time[part.id])}`}
            style={{ width: `${(time[part.id] / scale) * 100}%`, background: part.color }}
          />
        ),
      )}
    </div>
  )
}

export function TimeMix({ report }: { readonly report: UsageReport }) {
  const navigate = useNavigate()
  const sessions = useAtomValue(allSessionsAtom)
  const threads = useMemo(
    () =>
      new Map(
        AsyncResult.isSuccess(sessions)
          ? sessions.value.map((session) => [session.id as string, session] as const)
          : [],
      ),
    [sessions],
  )
  const time = report.time
  if (time === undefined || totalOf(time) <= 0) return null
  const top = (report.timeBySession ?? []).slice(0, THREADS_SHOWN)
  const widest = Math.max(1, ...top.map((row) => totalOf(row.time)))

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">Where the time went</h3>
        <span className="text-xs text-muted-foreground">
          Across every thread open in this range
        </span>
      </div>
      <TimeBar time={time} scale={totalOf(time)} />
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
        {TIME_PARTS.map((part) => (
          <div key={part.id} className="flex items-center gap-1.5">
            <span className="size-2 shrink-0 rounded-[2px]" style={{ background: part.color }} />
            <dt className="text-muted-foreground">{part.label}</dt>
            <dd className="ml-auto font-medium tabular-nums sm:ml-1">
              {formatSpan(time[part.id])}
            </dd>
          </div>
        ))}
      </dl>
      {top.length > 0 && (
        <ul className="mt-2 flex flex-col gap-2">
          {top.map((row) => {
            const session = threads.get(row.sessionId)
            return (
              <li key={row.sessionId}>
                <button
                  type="button"
                  disabled={session === undefined}
                  className="flex w-full flex-col gap-1 rounded-md px-1 py-0.5 text-left hover:bg-muted/60 disabled:pointer-events-none"
                  onClick={() => {
                    if (session === undefined) return
                    closeUsage()
                    void navigate({
                      to: "/projects/$projectId/sessions/$sessionId",
                      params: { projectId: session.projectId, sessionId: session.id },
                    })
                  }}
                >
                  <span className="flex min-w-0 items-baseline gap-2 text-xs">
                    <span className="min-w-0 flex-1 truncate">
                      {session?.title ?? "A removed thread"}
                    </span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      worked {formatSpan(row.time.workingMs)} · waited{" "}
                      {formatSpan(row.time.waitingMs)}
                    </span>
                  </span>
                  <TimeBar time={row.time} scale={widest} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
